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
| unset or `intent-os`    | `~/.local/lib/intentsolutions/intent-os-main/ops/disclosure-policy/live/preflight.sh` | `…/brain-ingest-gate.sh` beside it                  |
| `bundled`               | `default-capture-preflight.sh` beside the compile script                              | `default-capture-gate.sh` beside the compile script |
| anything else           | the run stops (exit 2)                                                                | —                                                   |

`TEAMKB_C8_PREFLIGHT` and `TEAMKB_C8_GATE` still override either file with an
operator's own policy, under either setting.

**There is no automatic fallback.** If the intent-os install is missing and the
operator has not chosen `bundled`, the run stops. Losing the stricter policy on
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
