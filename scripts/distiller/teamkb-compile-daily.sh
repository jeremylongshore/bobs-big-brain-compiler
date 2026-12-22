#!/usr/bin/env bash
# Nightly autonomous /teamkb-compile — compiles yesterday's work into the governed brain.
#
# REPO-CANONICAL COPY (bead intentional-cognition-os-l13.9). This is the versioned
# distiller payload for the separately governed umbrella bundle flow;
# installed-copy behavior is defined by that flow.
# Edit this source, not an installed runtime copy.
#
# Runs LOCALLY (cloud Routines can't reach the tailnet-bound brain / local ~/.teamkb).
# Scheduled ~03:30 via crontab, BEFORE the 04:30 teamkb-backup.timer, so the night's
# new memories land in that night's backup.
#
# Agent: TEAMKB_AGENT=minimax|grok|claude. Required, no default: it decides which
# model provider receives the day's material and what the run costs.
#   minimax → the claude CLI pointed at MiniMax's Anthropic-compatible endpoint
#             (ANTHROPIC_BASE_URL=https://api.minimax.io/anthropic, model MiniMax-M3,
#             x-api-key auth = MINIMAX_API_KEY). This is an OFFLINE compile-time role:
#             the model only PROPOSES candidates; the deterministic INTKB govern
#             kernel (dedupe → policy → promotion) still owns admission. Missing
#             key/binary fails visibly without changing provider implicitly.
#   grok    → historical runner; refused until its per-run C8 MCP path is verified.
#   claude  → the original Anthropic path (weekly-rate-limit killed the 2026-07-14
#             nightly; kept as a manual override).
#
# Distiller eval (l13.9): after each run, eval-distiller-output.mjs (sibling file)
# runs DETERMINISTIC groundedness checks over the night's promoted candidates —
# citation well-formed → cited kb-export doc exists → title content-word overlap
# with the cited doc. No LLM, no key. Result is folded into the digest email; a
# failing eval never flips the compile status (diagnostic, loud, non-gating).
#
# Mode: digest-first; graduates after distinct prior digest outcomes match their
# verification receipts (see MODE section). Failed or unverified rows do not count.
#
# Concurrency (bead compile-then-govern-e06.12 / risk 010-AT-RISK R13 / umbrella #27):
#   All ~/.teamkb writers serialize on flocks; this wrapper takes .compile.lock and
#   MUST NOT hold .write.lock across the agent run (deadlocks brain_govern —
#   incident 2026-07-12..14).

set -uo pipefail
# Scratch files (signal doc, transcripts, digest, candidates) can contain
# secret-bearing transcript material — keep everything we write owner-only.
umask 077

# Cron PATH is minimal — keep local tools reachable.
export PATH="${HOME}/.local/bin:${HOME}/.bun/bin:${HOME}/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"

# ── Config ───────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="${TEAMKB_SKILL_DIR:-$HOME/.claude/skills/teamkb-compile}"
MCP_CONFIG="$SKILL_DIR/scripts/brain-mcp-config.json"
DECISIONS="$SKILL_DIR/methodology/decisions.jsonl"
# Email is off unless TEAMKB_EMAIL_TO names a recipient. TEAMKB_EMAIL_SCRIPT is
# any Node script taking --to, --subject and --body.
EMAIL_SCRIPT="${TEAMKB_EMAIL_SCRIPT:-$HOME/.claude/skills/email/scripts/send-email.cjs}"
EMAIL_TO="${TEAMKB_EMAIL_TO:-}"
SCRATCH="${TEAMKB_COMPILE_SCRATCH:-/tmp/teamkb-compile}"
LOG_DIR="${TEAMKB_COMPILE_LOG_DIR:-$HOME/.local/state/teamkb-compile-daily}"
ALERT_FLOOR_LIB="${TEAMKB_ALERT_FLOOR:-$HOME/bin/lib/alert-floor.sh}"

# Agent: minimax | grok | claude, required. See header.
TEAMKB_AGENT="${TEAMKB_AGENT:-}"
TEAMKB_MAX_TURNS="${TEAMKB_MAX_TURNS:-120}"
GROK_BIN="${GROK_BIN:-$(command -v grok 2>/dev/null || true)}"
CLAUDE_BIN="${CLAUDE_BIN:-$(command -v claude 2>/dev/null || true)}"

# MiniMax (l13.9): Anthropic-compatible endpoint + model. The key comes from env
# MINIMAX_API_KEY, else is decrypted IN-PROCESS from the sops-encrypted estate
# dotenv (never written to disk, never logged).
MINIMAX_BASE_URL="${MINIMAX_BASE_URL:-https://api.minimax.io/anthropic}"
MINIMAX_MODEL="${MINIMAX_MODEL:-MiniMax-M3}"
MINIMAX_SOPS_FILE="${MINIMAX_SOPS_FILE:-$HOME/.config/intentsolutions/api-providers.sops.json}"
MINIMAX_KEY=""   # resolved by resolve_minimax_key; NEVER log or interpolate into command strings

# Distiller-output eval (l13.9): deterministic groundedness harness, sibling file.
DISTILLER_EVAL="${DISTILLER_EVAL:-$SCRIPT_DIR/eval-distiller-output.mjs}"
KB_EXPORT_DIR="${KB_EXPORT_DIR:-$HOME/.teamkb/kb-export}"

# ── Inbox review phase (jfv.8 / 014-AT-DECR) ──────────────────────────────────
# After compiling MY day, review the TEAM's quarantined proposals with the agent
# reviewer. Runs in the SAME flock (sequential — never overlaps the compile). Live
# vs dry-run is tied to the compile MODE: `auto` → live (brain_approve/reject),
# `digest` → --dry-run (print verdicts only). So the ONE self-graduation gates
# both — the review never writes until the compile is already trusted to. Skipped
# cleanly unless the dedicated teamkb-review-agent admin token is provisioned.
REVIEW_SKILL_DIR="${TEAMKB_REVIEW_SKILL_DIR:-$HOME/.claude/skills/teamkb-review}"
REVIEW_MCP_CONFIG="$REVIEW_SKILL_DIR/scripts/review-mcp-config.json"
REVIEW_TOKEN_FILE="${TEAMKB_REVIEW_TOKEN_FILE:-$HOME/.teamkb/.review-agent-token}"
# The team brain API the review talks to. Unset = no review. Deliberately not
# TEAMKB_API_URL: that name, set in this script's environment, would also put the
# compile agent's brain connection into team mode.
REVIEW_API_URL="${TEAMKB_REVIEW_API_URL:-}"
REVIEW_TIMEOUT_SECS="${TEAMKB_REVIEW_TIMEOUT:-900}" # 15 min ceiling for the review pass
# The review agent's whole toolset, enforced by the CLI in dontAsk mode: anything
# not listed is refused, not prompted for. It runs as the operator's user on the box
# that owns ~/.teamkb, and with every tool approved it resolved holds through the
# local curator CLI (recording itself as a human) that the API refuses it. It needs
# phase-marker echoes, Read for its references, and the team-mode brain tools.
REVIEW_ALLOWED_TOOLS="Read Bash(echo:*) mcp__governed-brain__brain_status mcp__governed-brain__brain_inbox mcp__governed-brain__brain_search mcp__governed-brain__brain_approve mcp__governed-brain__brain_reject mcp__governed-brain__brain_holds mcp__governed-brain__brain_hold_recommend"
# The allow-list approves tools; it does not remove any. Under dontAsk the agent
# could still start a background subagent or a scheduled wakeup, and `claude -p`
# then waits for that background work until the timeout kills the review
# (rc=124 on 2026-12-19 and 2026-12-22). Limit the built-in tool set itself to
# what the review needs (Read,Bash; REVIEW_BUILTIN_TOOLS overrides, set at the
# point of use below); the brain tools come from the MCP config regardless.

TIMEOUT_SECS="${TEAMKB_COMPILE_TIMEOUT:-1800}" # 30 min hard ceiling
TARGET="${TEAMKB_COMPILE_DATE:-$(date -d 'yesterday' +%Y-%m-%d)}"
NEXT="$(date -d "$TARGET +1 day" +%Y-%m-%d)"
MODE_STATE="$LOG_DIR/mode"                      # persisted, self-managed mode
SOAK_NIGHTS="${TEAMKB_COMPILE_SOAK_NIGHTS:-3}"  # clean digest nights before auto-graduation

mkdir -p "$LOG_DIR" "$SCRATCH"
chmod 700 "$SCRATCH" 2>/dev/null || true   # tighten even if it pre-existed loose
LOG="$LOG_DIR/run-${TARGET}.log"
DIGEST="$SCRATCH/digest-${TARGET}.md"

# Liveness markers are written by the scheduler, not here: cron runs this script under
# intent-os ops/runtime/with-liveness.sh, which writes .beat every run and .ok on exit 0 into
# the directory the dev-box liveness sweep reads. The markers this script used to write went to
# the retired ~/.local/state/notify-lib, so a healthy nightly compile showed as STOPPED
# (intent-os INC-2026-11-22). Exit codes are the contract: 0 = compiled, verified or a
# deliberate skip; non-zero = failed.

log() { echo "[$(date -Is)] $*" | tee -a "$LOG"; }

# Estate notification routing is optional for fresh clones, but when present
# it is the only status/failure transport. The home-directory wrapper is a shim;
# this repo copy owns the behavior that lands after merge.
# shellcheck source=notify-routing.sh
. "$SCRIPT_DIR/notify-routing.sh"
notify_routing_load

# ── MiniMax key resolution (l13.9) ───────────────────────────────────────────
# Env wins; else decrypt the estate dotenv via a sops PIPE (in-process only).
# Sets MINIMAX_KEY. Returns 1 (without logging any value) when unresolvable.
resolve_minimax_key() {
  if [ -n "${MINIMAX_API_KEY:-}" ]; then
    MINIMAX_KEY="$MINIMAX_API_KEY"
    return 0
  fi
  if command -v sops >/dev/null 2>&1 && [ -f "$MINIMAX_SOPS_FILE" ]; then
    # Current estate owner; decrypt into a pipe, never a file or diagnostic.
    MINIMAX_KEY="$(sops -d --input-type json --output-type json "$MINIMAX_SOPS_FILE" 2>/dev/null \
      | python3 -c 'import json,sys; value=json.load(sys.stdin).get("minimax",{}).get("key",""); sys.stdout.write(value if isinstance(value,str) else "")' 2>/dev/null)"
    [ -n "$MINIMAX_KEY" ] && return 0
  fi
  return 1
}

# Resolve which agent binary to use. TEAMKB_AGENT is the operator's choice of provider;
# a missing binary stops the run rather than sending the material to a different one.
resolve_agent() {
  case "${TEAMKB_AGENT}" in
    minimax|MiniMax|MINIMAX)
      if [ -n "$CLAUDE_BIN" ] && [ -x "$CLAUDE_BIN" ] && resolve_minimax_key; then
        AGENT_NAME=minimax; AGENT_BIN="$CLAUDE_BIN"; return 0
      fi
      log "FATAL: configured MiniMax key or Claude binary unavailable; no implicit provider change"
      return 1
      ;;
    grok|Grok|GROK)
      if [ -n "$GROK_BIN" ] && [ -x "$GROK_BIN" ]; then
        AGENT_NAME=grok; AGENT_BIN="$GROK_BIN"; return 0
      fi
      log "FATAL: TEAMKB_AGENT=grok but no grok binary (GROK_BIN=$GROK_BIN); no implicit provider change"
      return 1
      ;;
    claude|Claude|CLAUDE)
      if [ -n "$CLAUDE_BIN" ] && [ -x "$CLAUDE_BIN" ]; then
        AGENT_NAME=claude; AGENT_BIN="$CLAUDE_BIN"; return 0
      fi
      log "FATAL: TEAMKB_AGENT=claude but no claude binary (CLAUDE_BIN=$CLAUDE_BIN); no implicit provider change"
      return 1
      ;;
    *)
      log "FATAL: unknown TEAMKB_AGENT=${TEAMKB_AGENT} (want minimax|grok|claude)"; return 1
      ;;
  esac
}

# ── Inbox review (jfv.8 / 014-AT-DECR) ────────────────────────────────────────
# Sets the global REVIEW_SUMMARY (folded into the digest email). No-op + clear log
# line when the teamkb-review-agent token is not provisioned — that absence IS the
# deliberate activation gate (per the self-managing-rollout doctrine, nobody flips
# a switch; provisioning the token is the one deliberate step).
REVIEW_SUMMARY=""
record_review_metrics() {
  # Observation only: missing/unwritable telemetry must not alter compile/review status.
  if ! python3 "$SCRIPT_DIR/review-metrics.py" \
      --directory "$LOG_DIR" --target-date "$TARGET" --started-ns "$review_started_ns" \
      --configured "$TEAMKB_AGENT" --provider "${AGENT_NAME:-unknown}" \
      --model "$MINIMAX_MODEL" --mode "$MODE" "$@" >/dev/null 2>&1; then
    log "inbox review metrics unavailable (diagnostic only)"
  fi
  return 0
}
run_inbox_review() {
  local tok="" review_started_ns
  review_started_ns="$(python3 "$SCRIPT_DIR/review-metrics.py" clock 2>/dev/null)"
  if [ -z "$REVIEW_API_URL" ]; then
    log "inbox review SKIPPED — TEAMKB_REVIEW_API_URL is not set (no team brain to review)"
    REVIEW_SUMMARY="Inbox review: skipped (no team brain configured: TEAMKB_REVIEW_API_URL unset)."
    record_review_metrics --outcome skipped --reason no_api_url
    return 0
  fi
  if [ -n "${TEAMKB_REVIEW_AGENT_TOKEN:-}" ]; then
    tok="$TEAMKB_REVIEW_AGENT_TOKEN"
  elif [ -r "$REVIEW_TOKEN_FILE" ]; then
    tok="$(head -n1 "$REVIEW_TOKEN_FILE" 2>/dev/null)"
  fi
  if [ -z "$tok" ]; then
    log "inbox review SKIPPED — no teamkb-review-agent token ($REVIEW_TOKEN_FILE). Provision it to activate (see teamkb-review SKILL.md)."
    REVIEW_SUMMARY="Inbox review: skipped (no teamkb-review-agent token provisioned — the deliberate activation gate)."
    record_review_metrics --outcome skipped --reason no_token
    return 0
  fi
  if [ ! -f "$REVIEW_MCP_CONFIG" ]; then
    log "inbox review SKIPPED — review MCP config missing at $REVIEW_MCP_CONFIG"
    REVIEW_SUMMARY="Inbox review: skipped (review MCP config missing — run deploy-teamkb-compile.sh)."
    record_review_metrics --outcome skipped --reason missing_config
    return 0
  fi
  # Live iff the compile is in auto (the single self-graduation gates both); digest → dry-run.
  local review_flag="--dry-run"; [ "$MODE" = "auto" ] && review_flag=""
  local rlog="$SCRATCH/review-${TARGET}.log"
  # script -a appends: never attribute an earlier attempt's transcript to this one.
  local review_offset=0
  if [ -f "$rlog" ]; then review_offset="$(stat -c %s "$rlog" 2>/dev/null || echo 0)"; fi
  local review_cmd review_rc
  # Tokens/keys are exported ONLY into the invocation's environment — NEVER
  # interpolated into the `script -c` string (shell-injection risk if the token
  # had metacharacters). Never logged.
  case "${AGENT_NAME:-grok}" in
    grok)
      # Grok MCP governed-brain is already in ~/.grok/config.toml. Export team-mode
      # env so the MCP child inherits API URL + token (maps to remote/team mode).
      # CLAUDE_SKILL_DIR is what the skill docs reference for paths.
      review_cmd="$AGENT_BIN -p '/teamkb-review $review_flag' --always-approve --max-turns ${TEAMKB_MAX_TURNS} --cwd '$HOME' --rules 'CLAUDE_SKILL_DIR=$REVIEW_SKILL_DIR. Prefer brain_* MCP tools. Export-style path: use absolute skill dir above.'"
      log "Invoking: grok -p /teamkb-review ${review_flag:-（live）} (timeout ${REVIEW_TIMEOUT_SECS}s, max-turns ${TEAMKB_MAX_TURNS})"
      if TEAMKB_API_URL="$REVIEW_API_URL" \
         TEAMKB_API_TOKEN="$tok" \
         TEAMKB_REVIEW_AGENT_TOKEN="$tok" \
         CLAUDE_SKILL_DIR="$REVIEW_SKILL_DIR" \
         /usr/bin/timeout --kill-after=10s "$REVIEW_TIMEOUT_SECS" script -e -q -a \
           -c "$review_cmd" \
           "$rlog" >/dev/null 2>&1; then
        review_rc=0
      else
        review_rc=$?
      fi
      ;;
    minimax)
      # Same claude-CLI shape as the claude branch, but pointed at MiniMax's
      # Anthropic-compatible endpoint (x-api-key auth → ANTHROPIC_API_KEY).
      review_cmd="$AGENT_BIN -p '/teamkb-review $review_flag' --mcp-config '$REVIEW_MCP_CONFIG' --strict-mcp-config --permission-mode dontAsk --tools '${REVIEW_BUILTIN_TOOLS:-Read,Bash}' --allowedTools '$REVIEW_ALLOWED_TOOLS'"
      log "Invoking: claude(minimax) -p /teamkb-review ${review_flag:-（live）} (timeout ${REVIEW_TIMEOUT_SECS}s, model ${MINIMAX_MODEL})"
      if TEAMKB_API_URL="$REVIEW_API_URL" TEAMKB_REVIEW_AGENT_TOKEN="$tok" \
         ANTHROPIC_BASE_URL="$MINIMAX_BASE_URL" \
         ANTHROPIC_API_KEY="$MINIMAX_KEY" \
         ANTHROPIC_AUTH_TOKEN="" \
         ANTHROPIC_MODEL="$MINIMAX_MODEL" \
         ANTHROPIC_SMALL_FAST_MODEL="$MINIMAX_MODEL" \
         /usr/bin/timeout --kill-after=10s "$REVIEW_TIMEOUT_SECS" script -e -q -a \
           -c "$review_cmd" \
           "$rlog" >/dev/null 2>&1; then
        review_rc=0
      else
        review_rc=$?
      fi
      ;;
    claude|*)
      review_cmd="'$AGENT_BIN' -p '/teamkb-review $review_flag' --mcp-config '$REVIEW_MCP_CONFIG' --strict-mcp-config --permission-mode dontAsk --tools '${REVIEW_BUILTIN_TOOLS:-Read,Bash}' --allowedTools '$REVIEW_ALLOWED_TOOLS'"
      log "Invoking: $AGENT_BIN -p /teamkb-review ${review_flag:-（live）} (timeout ${REVIEW_TIMEOUT_SECS}s)"
      if TEAMKB_API_URL="$REVIEW_API_URL" TEAMKB_REVIEW_AGENT_TOKEN="$tok" \
         /usr/bin/timeout --kill-after=10s "$REVIEW_TIMEOUT_SECS" script -e -q -a \
           -c "$review_cmd" \
           "$rlog" >/dev/null 2>&1; then
        review_rc=0
      else
        review_rc=$?
      fi
      ;;
  esac
  local review_outcome=failed
  if [ "$review_rc" -eq 0 ]; then review_outcome=success
  elif [ "$review_rc" -eq 124 ]; then review_outcome=timeout; fi
  record_review_metrics --outcome "$review_outcome" --exit-code "$review_rc" \
    --transcript "$rlog" --offset "$review_offset"
  if [ "$review_rc" -eq 0 ]; then
    # Pull the agent's one-line tallies out of the transcript for the digest.
    local tally
    tally="$(grep -oE 'reviewed [0-9]+ · promoted [0-9]+ · held [0-9]+ · rejected [0-9]+( · refused-by-rules [0-9]+)?' "$rlog" 2>/dev/null | tail -1)"
    REVIEW_SUMMARY="Inbox review (${review_flag:-live}, agent=${AGENT_NAME:-?}): ${tally:-completed (see $rlog)}."
    log "inbox review OK — ${REVIEW_SUMMARY}"
  else
    REVIEW_SUMMARY="Inbox review: FAILED (rc=$review_rc, ${review_flag:-live}, agent=${AGENT_NAME:-?}) — see $rlog. (The compile still succeeded; review is best-effort.)"
    log "inbox review FAILED (rc=$review_rc) — see $rlog"
  fi
  return 0
}

# ── Distiller-output eval (l13.9) ─────────────────────────────────────────────
# Deterministic groundedness checks over tonight's promoted candidates. Sets
# DISTILLER_EVAL_SUMMARY for the digest email. Diagnostic + loud, never gating:
# a failing (or missing) eval cannot flip the compile STATUS. Every skip path
# logs its reason (env-gated degrade, never a crash).
#
# TIER SPLIT (deliberate, not a bug): THIS distiller eval is the DIGEST-ONLY,
# NON-GATING tier — cheap, deterministic, runs every night, informs the operator
# email. The GATING tier is a SEPARATE, scheduled job: scripts/eval/
# bbb-compile-faithfulness.sh (l13.10), an LLM-judge groundedness check against
# a committed floor whose regression alerts #cron-failures. Two tiers on purpose:
# a nightly no-cost signal here, a weekly floor-check ratchet there.
DISTILLER_EVAL_SUMMARY=""
run_distiller_eval() {
  if ! command -v node >/dev/null 2>&1; then
    log "distiller eval SKIPPED — node not on PATH"
    DISTILLER_EVAL_SUMMARY="Distiller eval: skipped (node not on PATH)."
    return 0
  fi
  if [ ! -f "$DISTILLER_EVAL" ]; then
    log "distiller eval SKIPPED — harness missing at $DISTILLER_EVAL"
    DISTILLER_EVAL_SUMMARY="Distiller eval: skipped (harness missing at $DISTILLER_EVAL)."
    return 0
  fi
  local elog="$SCRATCH/distiller-eval-${TARGET}.log"
  if node "$DISTILLER_EVAL" \
       --decisions "$DECISIONS" --date "$TARGET" --kb-export "$KB_EXPORT_DIR" \
       > "$elog" 2>&1; then
    DISTILLER_EVAL_SUMMARY="Distiller eval: $(tail -1 "$elog" 2>/dev/null)"
    log "distiller eval OK — ${DISTILLER_EVAL_SUMMARY}"
  else
    local erc=$?
    DISTILLER_EVAL_SUMMARY="Distiller eval: FAILED (rc=$erc) — $(tail -1 "$elog" 2>/dev/null) (diagnostic only; see $elog)"
    log "distiller eval FAILED (rc=$erc) — see $elog"
  fi
  return 0
}

# ── compile-level lock (NOT .write.lock) ──────────────────────────────────────
# Serializes concurrent compile wrappers (nightly vs on-push) on .compile.lock.
# MUST NOT hold ~/.teamkb/.write.lock across the headless agent compile: that is
# the same flock brain_govern needs, and holding it for the whole run deadlocks
# AUTO-mode promotion (incident 2026-07-12..14 — spool grew, brain_after unchanged).
# Backup still takes .write.lock itself; govern takes .write.lock itself — they
# serialize at the brain layer without the wrapper joining that lock.
TEAMKB_HOME="${TEAMKB_HOME:-$HOME/.teamkb}"
LOCK="${TEAMKB_COMPILE_LOCK:-$TEAMKB_HOME/.compile.lock}"
LOCK_WAIT="${TEAMKB_LOCK_WAIT:-10}"
if command -v flock >/dev/null 2>&1; then
  mkdir -p "$TEAMKB_HOME"
  exec 9>"$LOCK"
  if ! flock -w "$LOCK_WAIT" 9; then
    # exit 0 BEFORE the fail-loud EXIT trap is installed, so a lock-skip is silent
    # (a deferred compile is expected, not an incident).
    log "another compile holds $LOCK — skipping this compile run (will retry next trigger)"
    exit 0
  fi
  log "compile lock acquired ($LOCK) — brain .write.lock left free for brain_govern"
else
  # Without the lock two runs could compile the same day into the brain at once.
  log "FATAL: flock not on PATH — refusing to compile without the compile lock (install util-linux)"
  exit 69
fi

# ── Mode: self-managing (digest-first, AUTO-GRADUATES — no human flip) ─────────
# "I don't want to manage anything, the computer and AI should." The wrapper owns
# its own rollout: it soaks in digest mode, then graduates ITSELF to auto after
# SOAK_NIGHTS clean digest runs, and persists that decision. Resolution order:
#   1. explicit env override (TEAMKB_COMPILE_MODE) — escape hatch for test/revert
#   2. persisted state file ($MODE_STATE)
#   3. default: digest (seeds the state file)
MODE_SRC="default"
if [ -n "${TEAMKB_COMPILE_MODE:-}" ]; then
  MODE="$TEAMKB_COMPILE_MODE"; MODE_SRC="env-override"
elif [ -s "$MODE_STATE" ]; then
  MODE="$(tr -dc 'a-z' < "$MODE_STATE")"; MODE_SRC="state-file"
else
  MODE="digest"; echo digest > "$MODE_STATE"; MODE_SRC="default(seeded)"
fi
[ "$MODE" = "auto" ] || MODE="digest"           # sanitize anything unexpected → digest

# Auto-graduation: once enough clean digest nights have banked, flip to auto and
# persist it (one-way). Skipped when the mode came from an explicit env override.
GRADUATED=0; CLEAN_DIGESTS="n/a"
if [ "$MODE" = "digest" ] && [ "$MODE_SRC" != "env-override" ]; then
  CLEAN_DIGESTS=$(python3 "$SCRIPT_DIR/runtime-proof.py" clean-digest-count \
    --decisions "$DECISIONS" --date "$TARGET" --receipts-dir "$LOG_DIR")
  if [ "$CLEAN_DIGESTS" -ge "$SOAK_NIGHTS" ]; then
    MODE="auto"; GRADUATED=1
    # Persist the one-way graduation — but never as a side effect of a dry run.
    [ -z "${TEAMKB_COMPILE_DRYRUN:-}" ] && echo auto > "$MODE_STATE"
  fi
fi

log "=== teamkb-compile-daily start (target=$TARGET mode=$MODE src=$MODE_SRC soak=$CLEAN_DIGESTS/$SOAK_NIGHTS graduated=$GRADUATED) ==="
[ "$GRADUATED" -eq 1 ] && log "🎓 SELF-GRADUATED digest→auto after ${CLEAN_DIGESTS} clean digest nights (>= soak ${SOAK_NIGHTS}). Auto-promoting nightly from now on."

# ── Fail-loud guard ──────────────────────────────────────────────────────────
# Any non-zero exit that bypassed the normal notify path must still alert.
NOTIFIED=0
notify_unexpected_exit() {
  local rc=$?
  [ "$rc" -eq 0 ] && return
  [ "$NOTIFIED" -eq 1 ] && return
  log "ABNORMAL EXIT (rc=$rc) before normal notification — sending fail-loud alert"
  notify_estate "sys-incidents" \
    "teamkb-compile aborted early: ${TARGET}: early exit rc=${rc} — brain may not be updated. Check ${LOG}" \
    "TeamKB nightly compile aborted before its normal summary with exit code ${rc}; the brain may not be updated, so check the run log." \
    critical
  if [ -n "$EMAIL_TO" ] && command -v node >/dev/null 2>&1 && [ -f "$EMAIL_SCRIPT" ]; then
    /usr/bin/timeout --kill-after=5s 90 node "$EMAIL_SCRIPT" --to "$EMAIL_TO" \
      --subject "🚨 teamkb-compile aborted early: ${TARGET} (rc=${rc})" \
      --body "$(printf 'teamkb-compile exited abnormally (rc=%s) BEFORE its normal summary.\nTarget: %s  Mode: %s\n\nLast 30 log lines:\n%s\n' \
        "$rc" "$TARGET" "$MODE" "$(tail -30 "$LOG" 2>/dev/null)")" >/dev/null 2>&1 || true
  fi
}
trap notify_unexpected_exit EXIT

# ── Idempotency ──────────────────────────────────────────────────────────────
# If an audit record for this date already exists, this night already ran — no-op.
if python3 "$SCRIPT_DIR/runtime-proof.py" verified --decisions "$DECISIONS" --date "$TARGET" --mode "$MODE" --receipts-dir "$LOG_DIR"; then
  log "Audit record already exists for ${TARGET} — skipping (no-op)."
  NOTIFIED=1
  exit 0
fi

# A crash can leave the model's decision durable before independent verification.
# Verify/adopt that record without repeating capture or rewriting the old audit row.
if python3 "$SCRIPT_DIR/runtime-proof.py" completed --decisions "$DECISIONS" --date "$TARGET" --mode "$MODE"; then
  if python3 "$SCRIPT_DIR/runtime-proof.py" verify --decisions "$DECISIONS" --date "$TARGET" --mode "$MODE" \
      --config "$MCP_CONFIG" --output "$LOG_DIR/verified-${TARGET}.json" >> "$LOG" 2>&1; then
    log "Existing decision independently verified for ${TARGET}; no recapture needed."
    NOTIFIED=1
    exit 0
  fi
  log "FATAL: existing decision lacks independent live verification; retry retained"
  exit 1
fi


# C8-live preflight (intent-os ops/disclosure-policy/live — D88 Phase 2)
# Fail closed if C8 is not enforcing — never open a one-way door without the filter.
# The C8 gate runs from a deployed copy of reviewed intent-os main (a detached worktree), never the
# shared checkout, which follows whatever branch a session has out (intent-os spine-c67.10: the
# shared checkout once enforced a ruleset without the fine-grained GitHub token rule).
#
# Which capture policy runs (TEAMKB_CAPTURE_POLICY, required — there is no default):
#   intent-os            the intent-os disclosure-policy install below
#   bundled              the conservative gate shipped beside this script:
#                        default-capture-gate.sh, checked first by
#                        default-capture-preflight.sh
# TEAMKB_C8_PREFLIGHT / TEAMKB_C8_GATE override either file with an operator's
# own policy. There is no automatic fallback: a missing policy stops the run, so
# losing the intent-os install never silently downgrades to the bundled gate.
INTENT_OS_POLICY_DIR="$HOME/.local/lib/intentsolutions/intent-os-main/ops/disclosure-policy/live"
CAPTURE_POLICY="${TEAMKB_CAPTURE_POLICY:-}"
case "$CAPTURE_POLICY" in
  "")
    log "FATAL: TEAMKB_CAPTURE_POLICY is not set. Choose bundled (the gate shipped beside this script) or intent-os (the intent-os disclosure-policy install). There is no default."
    exit 78
    ;;
  intent-os)
    C8_LIVE_PREFLIGHT="${TEAMKB_C8_PREFLIGHT:-$INTENT_OS_POLICY_DIR/preflight.sh}"
    C8_GATE="${TEAMKB_C8_GATE:-$INTENT_OS_POLICY_DIR/brain-ingest-gate.sh}"
    ;;
  bundled)
    C8_LIVE_PREFLIGHT="${TEAMKB_C8_PREFLIGHT:-$SCRIPT_DIR/default-capture-preflight.sh}"
    C8_GATE="${TEAMKB_C8_GATE:-$SCRIPT_DIR/default-capture-gate.sh}"
    ;;
  *)
    log "FATAL: TEAMKB_CAPTURE_POLICY must be intent-os or bundled (got '$CAPTURE_POLICY')"
    exit 2
    ;;
esac
log "capture policy: $CAPTURE_POLICY"
if [ -f "$C8_LIVE_PREFLIGHT" ]; then
  # The bundled preflight is told which gate the run will use, so it tests that
  # gate and not merely its sibling file.
  if [ "$CAPTURE_POLICY" = bundled ]; then
    preflight_ok() { TEAMKB_C8_GATE="$C8_GATE" bash "$C8_LIVE_PREFLIGHT"; }
  else
    preflight_ok() { bash "$C8_LIVE_PREFLIGHT"; }
  fi
  if ! preflight_ok >> "$LOG" 2>&1; then
    log "FATAL: C8-live preflight failed — aborting compile (brain-ingest must not run without C8)"
    exit 2
  fi
  log "C8-live preflight OK — brain-ingest sink enforcing"
else
  log "FATAL: C8-live preflight script missing at $C8_LIVE_PREFLIGHT"
  exit 2
fi

# ── Preflight: brain reachable? ──────────────────────────────────────────────
if [ ! -f "$MCP_CONFIG" ]; then
  log "FATAL: MCP config missing at $MCP_CONFIG"; exit 1
fi

NATIVE_MCP_CONFIG="$MCP_CONFIG"
# The config may name settings such as ${TEAMKB_TENANT_ID} and
# ${TEAMKB_PLUGIN_RUNTIME}. Resolve it now, the same way the capture proxy and
# the verifier will, so an unset one stops the run before any agent starts.
if ! config_error="$(python3 - "$SCRIPT_DIR/c8-mcp.py" "$NATIVE_MCP_CONFIG" 2>&1 <<'PY_RESOLVE'
import importlib.util
import sys
spec = importlib.util.spec_from_file_location("nightly_c8", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
try:
    module.native_config(sys.argv[2])
except (ValueError, KeyError, OSError) as error:
    print(error)
    raise SystemExit(1)
PY_RESOLVE
)"; then
  log "FATAL: brain MCP config at $NATIVE_MCP_CONFIG cannot be resolved: ${config_error}"; exit 78
fi
MCP_CONFIG="$LOG_DIR/c8-mcp-${TARGET}.json"
if ! python3 - "$MCP_CONFIG" "$SCRIPT_DIR/c8-mcp.py" "$NATIVE_MCP_CONFIG" "$C8_GATE" "$LOG_DIR/c8-${TARGET}.jsonl" <<'PY_C8'
import json
from pathlib import Path
import sys
destination, proxy, config, gate, receipts = sys.argv[1:]
if not Path(proxy).is_file() or not Path(gate).is_file():
    raise SystemExit(1)
Path(destination).write_text(json.dumps({"mcpServers": {"governed-brain": {
    "command": "python3", "args": [proxy, "--config", config, "--gate", gate, "--receipts", receipts]
}}}) + '\n')
PY_C8
then
  log "FATAL: nightly C8 capture boundary unavailable"; exit 2
fi

# ── Resolve agent before dry-run / invoke ────────────────────────────────────
if [ -z "$TEAMKB_AGENT" ]; then
  log "FATAL: TEAMKB_AGENT is not set. Choose minimax, claude or grok: it decides which model provider receives the day's material and what the run costs. There is no default."
  exit 78
fi
if ! resolve_agent; then
  log "FATAL: cannot resolve agent"; exit 1
fi
log "agent resolved: name=${AGENT_NAME} bin=${AGENT_BIN} (TEAMKB_AGENT=${TEAMKB_AGENT})"

# ── Dry run: resolve mode + graduation, then stop (no agent, no writes) ──────
# For testing the self-management logic without a full ~9-min compile.
if [ -n "${TEAMKB_COMPILE_DRYRUN:-}" ]; then
  log "DRYRUN: would invoke ${AGENT_NAME} /teamkb-compile $TARGET $NEXT --$MODE (src=$MODE_SRC, graduated=$GRADUATED). No agent, no writes."
  NOTIFIED=1; exit 0
fi

# ── Run /teamkb-compile headlessly ───────────────────────────────────────────
# pty-wrap (script -e -q -a -c) so the CLI flushes incrementally instead of
# buffering until SIGKILL — keeps the log diagnosable on timeout.
#
# minimax: the claude CLI with MiniMax's Anthropic-compatible endpoint. The key
# is exported ONLY into the invocation env (never in the -c string, never
# logged). --strict-mcp-config loads ONLY governed-brain (local mode).
#
# Grok: skills load from ~/.claude/skills (compat); governed-brain MCP from
# ~/.grok/config.toml (local mode — no TEAMKB_API_URL). CLAUDE_SKILL_DIR is set
# so skill-doc path references resolve. max-turns bounds runaway tool loops.
#
# Claude: --strict-mcp-config loads ONLY governed-brain (local mode); the plugin
# is not in enabledPlugins so headless claude needs --mcp-config explicitly.
COMPILE_CMD=""
case "$AGENT_NAME" in
  grok)
    log "FATAL: Grok path has no verified per-run C8 MCP configuration; select minimax or claude"
    exit 2
    ;;
  minimax|claude)
    COMPILE_CMD="$AGENT_BIN -p '/teamkb-compile $TARGET $NEXT --$MODE' --mcp-config '$MCP_CONFIG' --strict-mcp-config --dangerously-skip-permissions"
    ;;
esac

log "Invoking: ${AGENT_NAME} -p /teamkb-compile $TARGET $NEXT --$MODE (timeout ${TIMEOUT_SECS}s, max-turns ${TEAMKB_MAX_TURNS}, pty-wrapped)"
# Explicit per-attempt context reaches Bash tools independently of PTY stdout.
# These are progress diagnostics, not proof that any phase succeeded.
export TEAMKB_PHASE_WRAPPED=1
export TEAMKB_PHASE_HELPER="$SCRIPT_DIR/runtime-proof.py"
export TEAMKB_PHASE_DATE="$TARGET" TEAMKB_PHASE_MODE="$MODE"
TEAMKB_PHASE_LOG="$(realpath -m -- "$LOG")"
export TEAMKB_PHASE_LOG
TEAMKB_PHASE_DECISIONS="$(realpath -m -- "$DECISIONS")"
TEAMKB_PHASE_DIGEST="$(realpath -m -- "$DIGEST")"
TEAMKB_PHASE_RECEIPTS="$(realpath -m -- "$LOG_DIR/c8-${TARGET}.jsonl")"
export TEAMKB_PHASE_DECISIONS TEAMKB_PHASE_DIGEST TEAMKB_PHASE_RECEIPTS
TEAMKB_PHASE_ATTEMPT=$(python3 -c 'import uuid; print(uuid.uuid4().hex)')
export TEAMKB_PHASE_ATTEMPT
if ! python3 "$TEAMKB_PHASE_HELPER" phase-start >> "$LOG" 2>&1; then
  log "FATAL: phase logging unavailable before agent invocation"; exit 2
fi
T0=$(date +%s)
if [ "$AGENT_NAME" = "minimax" ]; then
  # MiniMax env is scoped to this invocation only. x-api-key auth (verified
  # live 2026-07-20) → ANTHROPIC_API_KEY carries the MiniMax key.
  RUN_OK=0
  if CLAUDE_SKILL_DIR="$SKILL_DIR" \
     ANTHROPIC_BASE_URL="$MINIMAX_BASE_URL" \
     ANTHROPIC_API_KEY="$MINIMAX_KEY" \
     ANTHROPIC_AUTH_TOKEN="" \
     CLAUDE_CODE_OAUTH_TOKEN="" \
     ANTHROPIC_MODEL="$MINIMAX_MODEL" \
     ANTHROPIC_SMALL_FAST_MODEL="$MINIMAX_MODEL" \
     ANTHROPIC_DEFAULT_SONNET_MODEL="$MINIMAX_MODEL" \
     ANTHROPIC_DEFAULT_OPUS_MODEL="$MINIMAX_MODEL" \
     ANTHROPIC_DEFAULT_HAIKU_MODEL="$MINIMAX_MODEL" \
     /usr/bin/timeout --kill-after=10s "$TIMEOUT_SECS" script -e -q -a \
       -c "$COMPILE_CMD" \
       "$LOG" >/dev/null 2>&1; then RUN_OK=1; else EXIT=$?; fi
else
  RUN_OK=0
  if CLAUDE_SKILL_DIR="$SKILL_DIR" /usr/bin/timeout --kill-after=10s "$TIMEOUT_SECS" script -e -q -a \
       -c "$COMPILE_CMD" \
       "$LOG" >/dev/null 2>&1; then RUN_OK=1; else EXIT=$?; fi
fi
if [ "$RUN_OK" -eq 1 ]; then
  WALL=$(( $(date +%s) - T0 )); STATUS="OK"
  log "${AGENT_NAME} -p exited cleanly after ${WALL}s ($((WALL/60))m $((WALL%60))s)"
else
  WALL=$(( $(date +%s) - T0 ))
  if [ "${EXIT:-1}" = "124" ]; then STATUS="FAILED (timeout ${TIMEOUT_SECS}s)"; log "${AGENT_NAME} -p TIMED OUT after ${WALL}s"
  else STATUS="FAILED (exit ${EXIT:-1})"; log "${AGENT_NAME} -p exited non-zero (${EXIT:-1}) after ${WALL}s"; fi
fi

if ! python3 "$TEAMKB_PHASE_HELPER" phase-end >> "$LOG" 2>&1; then
  log "WARNING: phase summary unavailable; consult authoritative outcome receipts"
fi
unset TEAMKB_PHASE_WRAPPED TEAMKB_PHASE_HELPER TEAMKB_PHASE_LOG TEAMKB_PHASE_DATE TEAMKB_PHASE_MODE
unset TEAMKB_PHASE_DECISIONS TEAMKB_PHASE_DIGEST TEAMKB_PHASE_RECEIPTS TEAMKB_PHASE_ATTEMPT

# ── Classify result ──────────────────────────────────────────────────────────
HAS_RECORD=0
if python3 "$SCRIPT_DIR/runtime-proof.py" completed --decisions "$DECISIONS" --date "$TARGET" --mode "$MODE"; then
  HAS_RECORD=1
fi
if [ "$STATUS" = "OK" ]; then
  if ! python3 "$SCRIPT_DIR/runtime-proof.py" verify --decisions "$DECISIONS" --date "$TARGET" --mode "$MODE" \
      --config "$NATIVE_MCP_CONFIG" --output "$LOG_DIR/verified-${TARGET}.json" >> "$LOG" 2>&1; then
    STATUS="FAILED (missing or invalid governed outcome)"
    log "$STATUS — agent exit zero is insufficient"
  fi
fi

# ── Post-compile retrieval outcome gate (gybo.2 / Track A) ──────────────────
# Govern may report success while its derived qmd update was skipped or
# misrouted. The separate Registrar wrapper probes both live tenants and
# self-heals once; only its final known-positive canary result counts here.
# It runs only after the governed outcome is verified, so a failed or unproven
# compile is never masked by (or spent on) a reindex.
# Optional only by default: an explicitly set BBB_REINDEX_HEAL_BIN is required
# to exist; the default path is run when installed and skipped (with a warning
# in the digest) when not, so a server without the Registrar wrapper can compile.
HEAL_NOTE=""
run_reindex_heal() {
  local heal_bin="${BBB_REINDEX_HEAL_BIN:-$HOME/bin/bbb-reindex-heal.sh}"
  if [ -z "${BBB_REINDEX_HEAL_BIN:-}" ] && [ ! -e "$heal_bin" ]; then
    log "WARN: post-compile retrieval outcome gate not installed ($heal_bin) — skipped; set BBB_REINDEX_HEAL_BIN to require it"
    HEAL_NOTE="Retrieval check: skipped (bbb-reindex-heal.sh not installed); new memories are searchable after the next reindex."
    return 0
  fi
  if [ ! -x "$heal_bin" ]; then
    log "FATAL: post-compile reindex gate missing or not executable: $heal_bin"
    log "Install Registrar bin/bbb-reindex-heal.sh to ~/bin before enabling this compile path"
    return 1
  fi
  log "Running post-compile retrieval outcome gate: $heal_bin"
  local heal_rc=0
  "$heal_bin" >> "$LOG" 2>&1 || heal_rc=$?
  if [ "$heal_rc" -eq 0 ]; then
    log "post-compile retrieval outcome gate PASSED"
    return 0
  fi
  log "FATAL: post-compile retrieval outcome gate FAILED (rc=$heal_rc) — promoted memories may be unsearchable"
  return "$heal_rc"
}

if [ "$STATUS" = "OK" ]; then
  if ! run_reindex_heal; then
    STATUS="FAILED (post-compile reindex/self-heal gate)"
  fi
fi

# ── Distiller-output groundedness eval (l13.9) ───────────────────────────────
# Deterministic, diagnostic, non-gating. Only meaningful when tonight actually
# produced a record.
if [ "$HAS_RECORD" -eq 1 ]; then
  run_distiller_eval
else
  DISTILLER_EVAL_SUMMARY="Distiller eval: skipped (no record for ${TARGET})."
fi

# ── Review the team's quarantined inbox (jfv.8 / 014-AT-DECR) ─────────────────
# After compiling my own day, review the team's held proposals. Best-effort — a
# review failure never changes the compile STATUS (the brain is already updated).
if [ "$STATUS" = "OK" ]; then run_inbox_review; fi

# ── Consecutive-failure escalation ───────────────────────────────────────────
CONSEC=0
while IFS= read -r f; do
  if grep -qE "FAILED|TIMED OUT|FATAL" "$f" 2>/dev/null; then CONSEC=$((CONSEC+1)); else break; fi
done < <(find "$LOG_DIR" -maxdepth 1 -name 'run-*.log' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -10 | awk '{print $2}')
ESC_PREFIX=""; ESC_PRIO="default"
case "$STATUS" in FAILED*) [ "$CONSEC" -ge 3 ] && { ESC_PREFIX="🚨 ${CONSEC}-DAY STREAK: "; ESC_PRIO="max"; } ;; esac

# Self-management footer: graduation banner, or soak progress (no manual flip).
GRAD_NOTE=""; SOAK_NOTE=""
if [ "$GRADUATED" -eq 1 ]; then
  GRAD_NOTE="🎓 Self-graduated to AUTO-PROMOTE this run (soak met). Nothing to do — the brain updates itself nightly from here."
elif [ "$MODE" = "digest" ] && [ "$MODE_SRC" != "env-override" ] && [ "$CLEAN_DIGESTS" != "n/a" ]; then
  SOAK_NOTE="Self-managed rollout: ${CLEAN_DIGESTS}/${SOAK_NIGHTS} clean digest nights banked. It auto-promotes on its own once the soak is met — nothing for you to flip."
fi

# ── Email: the digest (preferred) or the log tail ────────────────────────────
if [ -f "$DIGEST" ]; then
  BODY="$(cat "$DIGEST")

--------------------------------------------------------------------------------
Run: ${STATUS} · ${WALL}s · mode=${MODE} · agent=${AGENT_NAME} · full log: ${LOG}
${DISTILLER_EVAL_SUMMARY}
${REVIEW_SUMMARY}
${HEAL_NOTE:+${HEAL_NOTE}
}${GRAD_NOTE}${SOAK_NOTE}"
  SUBJECT="${ESC_PREFIX}teamkb-compile ${TARGET} (${MODE}) — ${STATUS}"
else
  BODY="teamkb-compile ${TARGET} (mode=${MODE}, agent=${AGENT_NAME}) — ${STATUS}
No digest file was written ($DIGEST). Likely no activity, or the run failed before Phase 5.
${DISTILLER_EVAL_SUMMARY}
${REVIEW_SUMMARY}

Last 50 log lines (full log: ${LOG}):
================================================================================
$(tail -50 "$LOG" 2>/dev/null)"
  SUBJECT="${ESC_PREFIX}teamkb-compile ${TARGET} (${MODE}) — ${STATUS}"
fi

if [ -z "$EMAIL_TO" ]; then
  log "email: off (TEAMKB_EMAIL_TO not set); the digest stays in $SCRATCH"
elif ! command -v node >/dev/null 2>&1 || [ ! -f "$EMAIL_SCRIPT" ]; then
  log "WARN: email to $EMAIL_TO not sent — node or $EMAIL_SCRIPT is missing"
else
  /usr/bin/timeout --kill-after=5s 90 node "$EMAIL_SCRIPT" --to "$EMAIL_TO" --subject "$SUBJECT" --body "$BODY" >> "$LOG" 2>&1 \
    || log "Email send failed — see log"
fi

# ── Estate status alert (content stays in the email) ─────────────────────────
# The shared Intent OS alert-floor seam owns MiniMax-first wording, raw-evidence
# preservation, canonical Buzz aliases, and honest delivery accounting. The
# wrapper supplies a readable deterministic fallback for every event.
case "$STATUS" in
  OK*) _t="teamkb-compile ${MODE} OK"; _g=""
       [ "$GRADUATED" -eq 1 ] && { _t="teamkb-compile graduated to AUTO"; _g=" and graduated to auto-promote"; }
       notify_estate "sys-automation" \
         "${TARGET}: ${_t} — ${STATUS}${GRAD_NOTE:+ — ${GRAD_NOTE}}" \
         "TeamKB nightly compile completed for ${TARGET} in ${MODE} mode${_g}." \
         info ;;
  *)   notify_estate "sys-automation" \
         "teamkb-compile failed: ${TARGET}: ${STATUS} (${CONSEC}-day streak). Log: $LOG" \
         "TeamKB nightly compile failed for ${TARGET}; failure streak is ${CONSEC} days, so check the run log." \
         high ;;
esac

NOTIFIED=1
log "=== teamkb-compile-daily end (${STATUS}) ==="
# Exit 0 only on genuine success; the liveness wrapper turns that into .ok.
case "$STATUS" in
  OK*)
    exit 0
    ;;
  *)
    exit 1
    ;;
esac
