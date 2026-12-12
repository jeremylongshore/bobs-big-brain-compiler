/**
 * A git hook or `git rebase --exec` exports variables that bind every child
 * git command to the caller's repository. Tests here create repositories in
 * scratch directories; with the binding inherited, `git init <dir>` and the
 * commands after it act on the caller's repository instead. This is the list
 * `git rev-parse --local-env-vars` prints. It is dropped before any test runs
 * and never restored.
 */
for (const key of [
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CONFIG',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT',
  'GIT_OBJECT_DIRECTORY',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_GRAFT_FILE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_REPLACE_REF_BASE',
  'GIT_PREFIX',
  'GIT_SHALLOW_FILE',
  'GIT_COMMON_DIR',
]) {
  delete process.env[key];
}
