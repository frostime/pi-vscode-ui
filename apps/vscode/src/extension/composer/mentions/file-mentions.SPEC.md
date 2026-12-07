# File path completion

Typing `@` completes path references, never file contents. Shared search is owned by `apps/pi-client/src/host/file-search/`; this adapter supplies the VS Code editor specials.

- The Host searches only the active Session's working directory using `fd` from PATH or Pi's managed bin directory. It prefers the first discovered fd 10.0.0 or newer. With only an older version, file completion remains available but directory rows are disabled; VS Code warns on first use per Connection. Missing `fd` is reported in the completion menu.
- Each query starts a fresh fd process with a deadline; a newer query terminates the previous process. No workspace path catalog is retained.
- With fd 10.0.0 or newer, searches include files and directories. Searches respect ignore files by default, apply `files.exclude`, and additionally apply `search.exclude` unless disabled. `.git` and `node_modules` are always excluded.
