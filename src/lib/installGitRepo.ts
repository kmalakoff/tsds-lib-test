import spawn, { type SpawnError } from 'cross-spawn-cb';
import fs from 'fs';
import { safeRm } from 'fs-remove-compat';
import mkdirp from 'mkdirp-classic';
import { bind } from 'node-version-call';
import path from 'path';
import Queue from 'queue-cb';
import type { CommandCallback, CommandOptions } from 'tsds-lib';
import url from 'url';
import type { InstallOptions } from '../types.ts';

const major = +process.versions.node.split('.')[0];
// `node -e`, `node -p` and stdin scripts define require and __filename as globals, so a typeof check alone
// sends the ESM build down the CJS branch there; only the CJS build has module-scoped bindings that differ from the globals.
const __dirname = path.dirname(typeof __filename !== 'undefined' && __filename !== global.__filename ? __filename : url.fileURLToPath(import.meta.url));
const dist = path.join(__dirname, '..', '..');

interface QuietSpawnError extends SpawnError {
  command?: string;
  args?: string[];
  cwd?: string;
}

function spawnQuiet(command: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }, callback: (err?: Error | null) => void) {
  spawn(command, args, { ...options, encoding: 'utf8' }, (err?: SpawnError) => {
    if (err) {
      const qerr = err as QuietSpawnError;
      const cmdString = `${command} ${args.join(' ')}`;
      qerr.message = `Command failed: ${cmdString}\n${qerr.message}`;
      qerr.command = command;
      qerr.args = args;
      qerr.cwd = options.cwd;
      if (qerr.stderr) qerr.message += `\nstderr: ${qerr.stderr}`;
      if (qerr.stdout) qerr.message += `\nstdout: ${qerr.stdout}`;
    }
    callback(err);
  });
}

function checkDirectoryExists(dest: string, callback: (err: Error | null, exists?: boolean) => void) {
  fs.stat(dest, (err) => {
    if (err && err.code === 'ENOENT') callback(null, false);
    else if (err) callback(err);
    else callback(null, true);
  });
}

function cloneRepository(repo: string, dest: string, callback: (err?: Error | null) => void) {
  const parentDir = path.dirname(dest);
  const repoName = path.basename(dest);
  const queue = new Queue(1);
  queue.defer((cb) => mkdirp(dest, (err) => cb(err)));
  queue.defer((cb) => spawnQuiet('git', ['clone', repo, repoName], { cwd: parentDir }, cb));
  queue.await(callback);
}

function updateRepository(dest: string, callback: (err?: Error | null) => void) {
  const queue = new Queue(1);
  queue.defer((cb) => spawnQuiet('git', ['clean', '-fd'], { cwd: dest }, cb));
  queue.defer((cb) => spawnQuiet('git', ['reset', '--hard', 'HEAD'], { cwd: dest }, cb));
  queue.defer((cb) => spawnQuiet('git', ['pull', '--rebase'], { cwd: dest }, cb));
  queue.await(callback);
}

// npm run exports npm config as npm_config_* vars; an inherited allow-scripts
// is command-line scoped, which npm rejects for project installs.
function installEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.npm_config_allow_scripts;
  return env;
}

function installDependencies(dest: string, callback: (err?: Error | null) => void) {
  spawnQuiet('npm', ['install'], { cwd: dest, env: installEnv() }, callback);
}

function cleanInstall(repo: string, dest: string, callback: (err?: Error | null) => void) {
  const queue = new Queue(1);
  queue.defer((cb) => safeRm(dest, (err) => cb(err)));
  queue.defer(cloneRepository.bind(null, repo, dest));
  queue.defer(installDependencies.bind(null, dest));
  queue.await(callback);
}

function run(repo: string, dest: string, options: CommandOptions | InstallOptions, callback: CommandCallback) {
  const installOptions = options as InstallOptions;

  if (installOptions.clean) {
    cleanInstall(repo, dest, callback);
  } else {
    checkDirectoryExists(dest, (err, exists) => {
      if (err) return callback(err);
      const queue = new Queue(1);
      // The checkout is cloned, updated and installed in place, on purpose:
      // - it floats: every call resets it and pulls, so callers test against the fixture's latest commit, never a pinned one.
      // - it is not built in a staging folder and renamed (the staged-cache pattern): renaming a tree that holds node_modules fails
      //   on Windows when any file in it is open, and breaks anything that recorded its own path while installing.
      // - an interrupted clone or install needs no cleanup: the next call updates the checkout and installs again.
      if (!exists) {
        queue.defer(cloneRepository.bind(null, repo, dest));
        queue.defer(installDependencies.bind(null, dest));
      } else {
        queue.defer((cb) => {
          updateRepository(dest, (err2?: Error | null) => {
            if (err2) return cleanInstall(repo, dest, cb);
            installDependencies(dest, cb);
          });
        });
      }
      queue.await(callback);
    });
  }
}

type installGitRepoFunction = (repo: string, dest: string, options: CommandOptions, callback: CommandCallback) => void;

const worker = (major >= 20 ? run : bind('>=20', path.join(dist, 'cjs', 'lib', 'installGitRepo.js'), { callbacks: true })) as installGitRepoFunction;

export default function installGitRepo(repo: string, dest: string, callback: CommandCallback): void;
export default function installGitRepo(repo: string, dest: string, options: CommandOptions, callback: CommandCallback): void;
export default function installGitRepo(repo: string, dest: string): Promise<null>;
export default function installGitRepo(repo: string, dest: string, options: CommandOptions): Promise<null>;
export default function installGitRepo(repo: string, dest: string, options?: CommandOptions | CommandCallback, callback?: CommandCallback): void | Promise<null> {
  callback = typeof options === 'function' ? options : callback;
  options = typeof options === 'function' ? {} : ((options || {}) as CommandOptions);

  if (typeof callback === 'function') return worker(repo, dest, options, callback) as void;
  return new Promise((resolve, reject) => worker(repo, dest, options, (err) => (err ? reject(err) : resolve(null))));
}
