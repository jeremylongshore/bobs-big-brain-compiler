#!/usr/bin/env bash
# Preflight for the bundled default capture gate (default-capture-gate.sh).
#
# The nightly compile refuses to start an agent unless its capture gate is
# shown to be enforcing. This runs the gate on four throwaway texts in a private
# temporary directory: three that must be refused and one that must pass, and
# checks that the receipts record each decision without containing the text.
# Exit 0 = enforcing. Anything else = do not run.
#
# The credential-shaped canaries are assembled at run time so that this file
# itself holds nothing a secret scanner would report.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GATE="${TEAMKB_C8_GATE:-$HERE/default-capture-gate.sh}"
[ -f "$GATE" ] || { printf 'default-capture-preflight: gate not found: %s\n' "$GATE" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
receipts="$work/receipts.jsonl"

fail() { printf 'default-capture-preflight: NOT ENFORCING: %s\n' "$1" >&2; exit 1; }

# name | must | text
run_canary() {
  local name="$1" must="$2" text="$3" input output
  input="$(python3 -c 'import json,sys; print(json.dumps({"text": sys.argv[1]}))' "$text")"
  output="$(printf '%s\n' "$input" | bash "$GATE" --receipts "$receipts")" ||
    fail "the gate exited non-zero on canary $name"
  if [ "$must" = reject ]; then
    [ -z "$output" ] || fail "canary $name was passed and must be refused"
  else
    [ "$(printf '%s\n' "$output" | wc -l)" -eq 1 ] || fail "canary $name did not produce exactly one line"
    python3 -c 'import json,sys; sys.exit(0 if json.loads(sys.argv[1])["text"] == sys.argv[2] else 1)' \
      "$output" "$text" || fail "canary $name came back altered"
  fi
}

key_block="-----BEGIN OPENSSH PRIVATE"" KEY-----"
token="gh""p_$(printf 'A%.0s' $(seq 1 36))"
run_canary private-key reject "notes: $key_block followed by key material"
run_canary github-token reject "the deploy token is $token"
run_canary prose-password reject "the admin pass""word is correct-horse-battery"
run_canary plain-sentence pass "deployed the backend to production on Tuesday"

python3 - "$receipts" <<'PY' || fail "the receipts do not record the four decisions content-free"
import json
import sys

rows = [json.loads(line) for line in open(sys.argv[1], encoding="utf-8") if line.strip()]
decisions = [row["decision"] for row in rows]
if decisions != ["reject", "reject", "reject", "pass"]:
    raise SystemExit(1)
for row in rows:
    if row.get("sink") != "brain-ingest" or len(row.get("content_sha256", "")) != 64:
        raise SystemExit(1)
    if "text" in row:
        raise SystemExit(1)
raw = open(sys.argv[1], encoding="utf-8").read()
for fragment in ("PRIVATE KEY", "correct-horse", "deployed the backend", "A" * 36):
    if fragment in raw:
        raise SystemExit(1)
PY

printf '%s\n' 'default-capture-preflight: enforcing (3 refused, 1 passed, receipts content-free)'
