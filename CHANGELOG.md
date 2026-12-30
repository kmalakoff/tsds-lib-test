# Changelog

All notable changes to tsds-lib-test are documented here.

## [1.21.14] - 2026-12-29

### Fixed

- After a first clone is interrupted (for example by Ctrl-C), the next run no longer cleans and resets the repository that surrounds the destination, discarding its uncommitted changes. The half-made folder is removed and cloned again.

## [1.21.13] - 2026-12-29

### Fixed

- Importing the ES module build from node -e, node -p or a script piped to Node no longer resolves files and dependencies from the current directory (or crashes); it now behaves as it does from a script file.
