// remove NODE_OPTIONS to not interfere with tests
delete process.env.NODE_OPTIONS;

import assert from 'assert';
import spawn from 'cross-spawn-cb';
import fs from 'fs';
import { safeRm } from 'fs-remove-compat';
import mkdirp from 'mkdirp-classic';
import path from 'path';
import Queue from 'queue-cb';
import { installGitRepo } from 'tsds-lib-test';
import url from 'url';

const __dirname = path.dirname(typeof __filename !== 'undefined' ? __filename : url.fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '..', '..', '.tmp', 'interrupted');
const SOURCE = path.join(TMP_DIR, 'source');
const OUTER = path.join(TMP_DIR, 'outer');
const DEST = path.join(OUTER, 'dest');

function git(cwd: string, args: string[], callback: (err?: Error | null) => void): void {
  spawn('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.test', ...args], { cwd, encoding: 'utf8' }, (err) => callback(err));
}

function makeRepository(dir: string, callback: (err?: Error | null) => void): void {
  const queue = new Queue(1);
  queue.defer((cb) => mkdirp(dir, (err) => cb(err)));
  queue.defer((cb) => fs.writeFile(path.join(dir, 'package.json'), '{"name":"fixture","version":"1.0.0"}', (err) => cb(err)));
  queue.defer(git.bind(null, dir, ['init', '-q']));
  queue.defer(git.bind(null, dir, ['add', 'package.json']));
  queue.defer(git.bind(null, dir, ['commit', '-qm', 'initial']));
  queue.await(callback);
}

describe('installGitRepo after an interrupted clone', () => {
  beforeEach((done) => {
    const queue = new Queue(1);
    queue.defer((cb) => safeRm(TMP_DIR, (err) => cb(err)));
    queue.defer(makeRepository.bind(null, SOURCE));
    queue.defer(makeRepository.bind(null, OUTER));
    // uncommitted work in the surrounding checkout
    queue.defer((cb) => fs.writeFile(path.join(OUTER, 'package.json'), 'edited', (err) => cb(err)));
    queue.defer((cb) => fs.writeFile(path.join(OUTER, 'untracked.txt'), 'untracked', (err) => cb(err)));
    queue.await(done);
  });
  after((done) => safeRm(TMP_DIR, done));

  // what a killed clone can leave behind
  ['dest', path.join('dest', '.git')].forEach((leftover) => {
    it(`leaves the outer checkout untouched with an empty ${leftover}`, (done) => {
      mkdirp.sync(path.join(OUTER, leftover));

      installGitRepo(SOURCE, DEST, (err?: Error | null): void => {
        if (err) return done(err);
        assert.equal(fs.readFileSync(path.join(OUTER, 'package.json'), 'utf8'), 'edited');
        assert.equal(fs.readFileSync(path.join(OUTER, 'untracked.txt'), 'utf8'), 'untracked');
        assert.ok(fs.existsSync(path.join(DEST, '.git', 'HEAD')));
        assert.ok(fs.existsSync(path.join(DEST, 'package.json')));
        done();
      });
    });
  });
});
