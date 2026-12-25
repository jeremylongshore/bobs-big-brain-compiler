#!/usr/bin/env bash
# Regression tests: the weekly faithfulness eval must FAIL (exit 2), not skip
# green, when no judge key can be found, and must report NOT MEASURED, not a
# regression or a pass, when the judge scored too little of the sample.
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

# A stub pnpm, and a node that answers only the eval call: run N prints
# $tmp/run-N.json. The script puts ~/.local/bin first on PATH.
real_node="$(command -v node)"
mkdir -p "$tmp/home/.local/bin"
printf '#!/bin/sh\nexit 0\n' > "$tmp/home/.local/bin/pnpm"
cat > "$tmp/home/.local/bin/node" <<EOF
#!/bin/sh
case "\$1" in
  packages/cli/dist/index.js)
    echo x >> "$tmp/calls"
    cat "$tmp/run-\$(wc -l < "$tmp/calls" | tr -d ' ').json" ;;
  *) exec "$real_node" "\$@" ;;
esac
EOF
chmod +x "$tmp/home/.local/bin/pnpm" "$tmp/home/.local/bin/node"

# result <run> <scored> <of> <score>
result() {
  "$real_node" -e '
    const [scored, of, score] = process.argv.slice(1).map(Number);
    const pages = Array.from({ length: of }, (_, i) => i < scored
      ? { scored: true, score, note: "ok" }
      : { scored: false, score: 0, note: "judge error: rate_limit_error (HTTP 429)" });
    console.log(JSON.stringify({ batch: { results: [{ spec: { type: "faithfulness" }, score,
      passed: score >= 0.8, threshold: 0.8, details: `${scored}/${of} scored`, pages }] } }));
  ' "$2" "$3" "$4" > "$tmp/run-$1.json"
}
run_eval() {
  : > "$tmp/calls"
  set +e
  out="$(env -i PATH="/usr/bin:/bin" HOME="$tmp/home" MINIMAX_API_KEY=stub \
    BBB_FAITHFULNESS_WORKSPACE="$tmp/brain" BBB_FAITHFULNESS_ATTEMPTS=2 \
    BBB_FAITHFULNESS_RETRY_WAIT=0 bash "$SCRIPT" 2>&1)"
  rc=$?
  set -e
  calls="$(wc -l < "$tmp/calls" | tr -d ' ')"
}

result 1 0 30 0; result 2 0 30 0; run_eval
[ "$rc" -eq 2 ] || fail "a judge that never answered: expected exit 2, got $rc"
grep -q 'NOT MEASURED: the judge scored 0 of 30 .*HTTP 429' <<<"$out" || fail "missing NOT MEASURED line"
grep -q 'REGRESSION' <<<"$out" && fail "an unmeasured run is not a regression"
[ "$calls" -eq 2 ] || fail "expected 2 attempts, got $calls"
echo "ok: a rate-limited judge is NOT MEASURED, not a regression"

result 1 5 30 1; result 2 23 30 1; run_eval
[ "$rc" -eq 2 ] || fail "23 of 30 scored: expected exit 2, got $rc"
grep -q 'PASS' <<<"$out" && fail "a thin sample must not pass"
echo "ok: a perfect score on under 80% of the sample does not pass"

result 1 0 30 0; result 2 24 30 0.97; run_eval
[ "$rc" -eq 0 ] || fail "recovered on retry: expected exit 0, got $rc"
grep -q 'PASS: faithfulness score=0.97' <<<"$out" || fail "missing PASS after retry"
echo "ok: a retry that scores 80% of the sample counts"

result 1 30 30 0.5; run_eval
[ "$rc" -eq 1 ] || fail "real regression: expected exit 1, got $rc"
grep -q 'REGRESSION' <<<"$out" || fail "missing REGRESSION line"
[ "$calls" -eq 1 ] || fail "a measured regression must not be retried, got $calls runs"
echo "ok: a measured drop is still a regression, with no retry"
