#!/usr/bin/env bash
# Run every test in one scripts/ subdirectory: each test-*.sh, then the Python
# unittest files (test_*.py) if any. Called by the affectest profile
# (.affectest.json) for a change in that directory, so a test file added there
# is picked up without editing the profile.
set -euo pipefail
dir="${1:?usage: run-dir-tests.sh <dir>}"
[[ -d "$dir" ]] || { echo "run-dir-tests: no such directory: $dir" >&2; exit 2; }
ran=0
for t in "$dir"/test-*.sh; do
  [[ -f "$t" ]] || continue
  echo "run-dir-tests: bash $t"
  bash "$t"
  ran=1
done
if compgen -G "$dir/test_*.py" >/dev/null; then
  echo "run-dir-tests: python3 -m unittest discover -s $dir -p 'test_*.py'"
  python3 -m unittest discover -s "$dir" -p 'test_*.py'
  ran=1
fi
# A directory with no tests must not read as a pass.
((ran == 1)) || { echo "run-dir-tests: $dir has no tests" >&2; exit 1; }
