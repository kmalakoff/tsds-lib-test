# Changelog

All notable changes to tsds-lib-test are documented here.

## [1.21.13] - 2026-12-29

### Fixed

- Importing the ES module build from node -e, node -p or a script piped to Node no longer resolves files and dependencies from the current directory (or crashes); it now behaves as it does from a script file.
