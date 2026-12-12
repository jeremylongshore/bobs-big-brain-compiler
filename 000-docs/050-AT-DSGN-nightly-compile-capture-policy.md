# Nightly compile capture policy: intent-os or the bundled gate

The nightly compile (`scripts/distiller/teamkb-compile-daily.sh`) never lets the
agent write to the brain directly. Every `brain_capture` the agent proposes goes
through `c8-mcp.py`, which forwards it only when a capture gate passes it and
writes a matching receipt. Before the agent starts, a preflight must show that
the gate is enforcing; otherwise the run stops with exit 2.

Until this change the gate and preflight came from one place only: the
intent-os disclosure-policy install. An install of the brain without that
repository could not run the nightly compile at all.

## Choosing the policy

| `TEAMKB_CAPTURE_POLICY` | Preflight                                                                             | Gate                                                |
| ----------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `intent-os`             | `~/.local/lib/intentsolutions/intent-os-main/ops/disclosure-policy/live/preflight.sh` | `…/brain-ingest-gate.sh` beside it                  |
| `bundled`               | `default-capture-preflight.sh` beside the compile script                              | `default-capture-gate.sh` beside the compile script |
| unset                   | the run stops (exit 78)                                                               | —                                                   |
| anything else           | the run stops (exit 2)                                                                | —                                                   |

`TEAMKB_C8_PREFLIGHT` and `TEAMKB_C8_GATE` still override either file with an
operator's own policy, under either setting.

**There is no default and no automatic fallback.** The operator chooses the
policy; an unset `TEAMKB_CAPTURE_POLICY` stops the run before anything else is
read. If `intent-os` is chosen and its install is missing, the run stops. Losing the stricter policy on
a machine that has it must never quietly switch that machine to the smaller
gate.

## What the bundled gate does

`default-capture-gate.sh` follows the same contract as the intent-os gate:
`--receipts <file>`, one `{"text": …}` JSON line per candidate on stdin, the same
line back on stdout for a pass and nothing for a refusal, exit 0 when it decided.
It refuses text matching any of 14 credential shapes (private key blocks, cloud
and provider keys, GitHub/Slack/npm/Stripe tokens, age secret keys, JSON web
tokens, bearer headers, credentials in URLs, secret assignments, passwords in
prose). Everything else passes.

Each receipt line holds the decision, the rule names, the text's SHA-256 and
byte length, the gate name and version. It never holds the text. The receipts
file is created with mode 0600 and each line is flushed to disk before a pass
is returned. Bad input (not JSON, no text, a non-string text) makes the gate
exit 2, which `c8-mcp.py` treats as "policy unavailable": the capture is not
forwarded.

`default-capture-preflight.sh` runs the gate on four throwaway texts in a
private temporary directory: three it must refuse, one it must pass. It then
checks that the receipts record those four decisions without any of the text.
Under `bundled` the compile script passes the gate it will actually use, so an
operator override is the gate that gets tested.

## What it does not do

It is a pattern check. It lowers the chance that a pasted credential is stored.
It does not prove that a text is safe to keep, and it cannot see a secret that
does not look like one. It knows nothing about a company's private names,
customers or confidentiality tiers; a business that needs those writes its own
gate to the same contract and names it with `TEAMKB_C8_GATE`. The brain's own
admission checks still apply after this gate.

## Bundle

The compile runs from a commit-addressed, hash-verified bundle installed by the
umbrella repository's `bin/install-teamkb-compiler.py`. Both new files are on its
optional-helper list: copied from the selected commit and pinned in the
manifest. A compile script that names them in a commit that lacks them is
refused at install time. The umbrella change must be deployed before a compiler
revision with these files is installed.

## Tests

`scripts/distiller/test_nightly_compile.py`:

- the run under `bundled` reaches the agent behind the shipped gate;
- no intent-os install and no choice stops before the agent;
- an unknown policy value stops before the agent;
- a pass-everything gate named under `bundled` fails the preflight;
- the bundled gate meets the `c8-mcp.py` contract, refuses each credential
  shape, passes four look-alike harmless texts, and fails closed on bad input.

## Other settings that used to name the original server

Added 2026-12-12 so the nightly runs on a server that is not ours. Each default
is either a standard Claude Code path or "off"; the original server sets its
own values in its crontab.

| Setting                   | Default                                         | What it does                                                                                                                                                                     |
| ------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEAMKB_SKILL_DIR`        | `~/.claude/skills/teamkb-compile`               | Where the compile skill, its MCP config and `decisions.jsonl` live (also read by `nightly-entry.py`).                                                                            |
| `TEAMKB_REVIEW_SKILL_DIR` | `~/.claude/skills/teamkb-review`                | Where the inbox-review skill and its MCP config live.                                                                                                                            |
| `TEAMKB_EMAIL_TO`         | unset: no email                                 | Recipient of the digest and of the early-abort mail. The digest always stays in the scratch directory.                                                                           |
| `TEAMKB_EMAIL_SCRIPT`     | `~/.claude/skills/email/scripts/send-email.cjs` | Any Node script taking `--to`, `--subject`, `--body`.                                                                                                                            |
| `TEAMKB_REVIEW_API_URL`   | unset: review skipped                           | The team brain API the inbox review talks to. Not `TEAMKB_API_URL`: in this script's environment that name would also put the compile agent's brain connection into team mode.   |
| `BBB_REINDEX_HEAL_BIN`    | `~/bin/bbb-reindex-heal.sh`                     | The post-compile retrieval check. Set explicitly: it must exist or the run fails. Left unset: run when installed, otherwise skipped with a line in the digest.                   |
| `TEAMKB_ALERT_CMD`        | unset: the alert floor if installed, else none  | Status and early-abort alerts go to this command as `<info\|high\|critical> <topic> <text>` (umbrella `000-docs/042`); exit 0 means accepted. When set, the floor is not loaded. |

The brain MCP config the compile skill ships may name settings as `$NAME` or
`${NAME}` (for example `${TEAMKB_TENANT_ID}` and `${TEAMKB_PLUGIN_RUNTIME}`).
The wrapper resolves it before any agent starts, the same way the capture proxy
and the verifier do, and stops with exit 78 when one is not set. An unset
variable would otherwise reach the brain as literal text, for example as a
tenant named `${TEAMKB_TENANT_ID}`.

`TEAMKB_AGENT` (`minimax`, `claude` or `grok`) has no default: the run stops
with exit 78 until it is set, because it decides which model provider receives
the day's material and what the run costs. `minimax` needs `MINIMAX_API_KEY`
(or the SOPS file named by `MINIMAX_SOPS_FILE`) and the Claude CLI; `claude`
uses the Claude CLI's own sign-in. A chosen agent whose binary is missing stops
the run (exit 1); it is never swapped for another provider.

Two behaviours changed with them: a missing `flock` now stops the run (exit 69)
instead of compiling without the lock, and the review's Claude branch runs the
configured binary (`CLAUDE_BIN`) rather than whatever `claude` is first on PATH.
