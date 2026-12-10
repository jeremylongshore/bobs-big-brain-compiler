#!/usr/bin/env bash
# Regression test: the weekly faithfulness eval must FAIL (exit 2), not skip
# green, when no judge key can be found (bead bd_000-projects-gy905.9).
set -euo pipefail
SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/bbb-compile-faithfulness.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/home" "$tmp/brain/.ico"
: > "$tmp/brain/.ico/state.db"

set +e
out="$(env -i PATH="/usr/bin:/bin" HOME="$tmp/home" \
  BBB_FAITHFULNESS_WORKSPACE="$tmp/brain" \
  BBB_FAITHFULNESS_PROVIDER_FILE="$tmp/missing.sops.json" \
  BBB_FAITHFULNESS_SOPS_FILE="$tmp/missing.env.sops" \
  bash "$SCRIPT" 2>&1)"
rc=$?
set -e

fail() { echo "FAIL: $*"; echo "$out"; exit 1; }
[ "$rc" -eq 2 ] || fail "expected exit 2 without a judge key, got $rc"
grep -q 'FAIL: no MINIMAX_API_KEY' <<<"$out" || fail "missing FAIL line"
grep -q 'SKIP' <<<"$out" && fail "must not report SKIP when the judge cannot run"
grep -q 'FAIL: no MINIMAX_API_KEY' "$tmp/home/.local/state/bbb-compile-faithfulness/history.log" \
  || fail "history.log must record the failure"
echo "ok: missing judge key exits 2 and records FAIL"
