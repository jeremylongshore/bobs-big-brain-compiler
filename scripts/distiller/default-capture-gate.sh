#!/usr/bin/env bash
# Bundled default capture gate for the nightly compile.
#
# The nightly job sends every proposed brain capture through a gate before the
# brain's own MCP server sees it (c8-mcp.py). An operator can point
# TEAMKB_C8_GATE at their own policy; this file is what runs when they have
# none. It is deliberately conservative and deliberately small: it refuses text
# that looks like it carries a credential and passes everything else. It knows
# nothing about any one company's private names or tiers.
#
# Contract (the one c8-mcp.py enforces):
#   bash default-capture-gate.sh --receipts <file>
#   stdin   JSON lines, each {"text": "..."}
#   stdout  the same JSON line again for each text that PASSES; nothing for a
#           text that is refused (never a redacted or altered text)
#   <file>  one appended JSON line per decision:
#           {"decision":"pass"|"reject","sink":"brain-ingest","content_sha256":…}
#           Receipts never contain the text, only its SHA-256 and rule names.
#   exit 0  the gate ran (whether it passed or refused); anything else means
#           the gate could not decide, which the caller treats as a refusal.
#
# This is a pattern check. It reduces the chance that a pasted credential is
# stored; it does not prove a text is safe to keep, and it cannot see a secret
# that does not look like one. The brain's own admission gate still applies
# after this one.
set -euo pipefail

receipts=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --receipts)
      receipts="${2-}"
      shift 2 || { printf '%s\n' 'default-capture-gate: --receipts needs a path' >&2; exit 2; }
      ;;
    *) printf 'default-capture-gate: unknown argument: %s\n' "$1" >&2; exit 2 ;;
  esac
done
[ -n "$receipts" ] || { printf '%s\n' 'default-capture-gate: --receipts <file> is required' >&2; exit 2; }
command -v python3 >/dev/null 2>&1 || { printf '%s\n' 'default-capture-gate: python3 not found' >&2; exit 2; }

# The program is passed with -c so that stdin stays free for the candidates.
read -r -d '' GATE_PROGRAM <<'PY' || true
import datetime
import hashlib
import json
import os
import re
import sys

# High-precision shapes first; the two prose rules at the end are the
# conservative part and will refuse some harmless text. That is the intended
# direction of error for a default.
RULES = [
    ("private-key-block", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")),
    ("aws-access-key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})")),
    ("llm-provider-key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}")),
    ("slack-token", re.compile(r"\bxox[abeprs]-[A-Za-z0-9-]{10,}")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("stripe-key", re.compile(r"\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}")),
    ("npm-token", re.compile(r"\bnpm_[A-Za-z0-9]{36}\b")),
    ("age-secret-key", re.compile(r"\bAGE-SECRET-KEY-1[0-9A-Z]{20,}")),
    ("json-web-token", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")),
    ("bearer-header", re.compile(r"(?i)\bauthorization\s*[:=]\s*\"?bearer\s+[A-Za-z0-9._~+/=-]{16,}")),
    ("credential-in-url", re.compile(r"\b[a-z][a-z0-9+.-]*://[^/\s:@]+:[^/\s:@]{3,}@")),
    # name = value, where the name says it is a secret and the value is not an
    # obvious reference ($VAR, ${VAR}, <placeholder>, {template}, (call), [list]).
    ("secret-assignment", re.compile(
        r"(?i)\b(?:password|passwd|passphrase|secret|api[_-]?key|access[_-]?key|auth[_-]?token|token)\b"
        r"\s*[:=]\s*[\"']?(?![$<{(\[\"'])[^\s\"',;]{8,}")),
    ("secret-in-prose", re.compile(
        r"(?i)\b(?:password|passphrase)\s+(?:is|was|=)\s+[\"']?[^\s\"']{6,}")),
]


def decide(text):
    return [name for name, pattern in RULES if pattern.search(text)]


def main():
    receipts = sys.argv[1]
    directory = os.path.dirname(os.path.abspath(receipts))
    os.makedirs(directory, exist_ok=True)
    descriptor = os.open(receipts, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
    with os.fdopen(descriptor, "a", encoding="utf-8") as ledger:
        for line in sys.stdin:
            if not line.strip():
                continue
            candidate = json.loads(line)
            text = candidate["text"]
            if not isinstance(text, str):
                raise ValueError("text must be a string")
            matched = decide(text)
            decision = "reject" if matched else "pass"
            ledger.write(json.dumps({
                "ts": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "gate": "bundled-default",
                "gate_version": 1,
                "sink": "brain-ingest",
                "decision": decision,
                "rules": matched,
                "content_sha256": hashlib.sha256(text.encode()).hexdigest(),
                "content_bytes": len(text.encode()),
            }, sort_keys=True) + "\n")
            # The receipt must be on disk before the caller sees a pass.
            ledger.flush()
            os.fsync(ledger.fileno())
            if decision == "pass":
                sys.stdout.write(json.dumps({"text": text}, ensure_ascii=False) + "\n")
                sys.stdout.flush()


try:
    main()
except (OSError, ValueError, KeyError, TypeError) as error:
    # Name the kind of failure only; never echo candidate text.
    print(f"default-capture-gate: could not decide ({type(error).__name__})", file=sys.stderr)
    raise SystemExit(2) from None
PY

exec python3 -c "$GATE_PROGRAM" "$receipts"
