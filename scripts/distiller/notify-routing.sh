#!/usr/bin/env bash
# Shared notification seam for the repo-canonical teamkb compile wrapper.
#
# Intent OS owns the canonical alert-floor implementation, INCLUDING the choice
# of delivery channel. The compiler only supplies the event and deterministic
# fallback wording; it must not own a second formatter, a credential-bearing
# transport, or an opinion about which transport the alert floor uses.
#
# This seam used to force the Buzz transport on every dispatch. When
# the alert floor's primary channel moved off Buzz (2026-11-19), that override
# kept sending compile alerts to a transport that was no longer installed, so a
# failed run fell through to the last-resort floor instead of the channel people
# read (run logs 2026-12-01 and 2026-12-05: buzz=fail email=fail spooled=1).

notify_routing_log() {
  if declare -F log >/dev/null 2>&1; then
    log "$1"
  elif [ -n "${LOG:-}" ]; then
    printf '[%s] %s\n' "$(date -Is)" "$1" >> "$LOG"
  else
    printf '%s\n' "$1" >&2
  fi
}

# Where alerts go, in order:
#   TEAMKB_ALERT_CMD set  that command, as `<info|high|critical> <topic> <text>`;
#                         exit 0 means accepted (contract: umbrella 000-docs/042).
#                         Any install; the alert floor is then not loaded.
#   the alert floor       ALERT_FLOOR_LIB (Intent OS af_dispatch), when readable.
#   neither               the alert is skipped and the log says so.
notify_routing_load() {
  NOTIFY_GOVERNED=0
  NOTIFY_COMMAND=0
  if [ -n "${TEAMKB_ALERT_CMD:-}" ]; then
    NOTIFY_COMMAND=1
    notify_routing_log "alerts go to TEAMKB_ALERT_CMD"
    return 0
  fi
  if [ -r "${ALERT_FLOOR_LIB:-}" ]; then
    # shellcheck disable=SC1090
    . "$ALERT_FLOOR_LIB" 2>/dev/null || true
    if declare -F af_dispatch >/dev/null 2>&1; then
      NOTIFY_GOVERNED=1
      notify_routing_log "governed alert-floor seam loaded from $ALERT_FLOOR_LIB"
    fi
  fi
  if [ "$NOTIFY_GOVERNED" -eq 0 ]; then
    notify_routing_log "WARN: governed alert-floor seam unavailable at ${ALERT_FLOOR_LIB:-unset} — notifications will be skipped"
  fi
  return 0
}

notify_estate() {
  local topic="${1:-sys-incidents}" raw="${2:-}" fallback="${3:-}" severity="${4:-info}" receipt rc
  [ -n "$raw" ] || return 0
  fallback="${fallback:-$raw}"

  if [ "${NOTIFY_COMMAND:-0}" -eq 1 ]; then
    # Bounded so a hung alert command cannot hold the end of the run.
    rc=0
    /usr/bin/timeout --kill-after=5s 30 "$TEAMKB_ALERT_CMD" "$severity" "$topic" "$raw" \
      >>"${LOG:-/dev/null}" 2>&1 || rc=$?
    [ "$rc" -eq 0 ] || notify_routing_log "WARN: the alert command did not accept topic=$topic (rc=$rc)"
    return 0
  fi

  if [ "${NOTIFY_GOVERNED:-0}" -eq 1 ]; then
    # Intent OS owns MiniMax-first redacted formatting, evidence preservation,
    # canonical topic aliases, retry/floor behavior, and honest receipts.
    # No transport override: the alert floor's own default decides the channel.
    receipt="$(AF_LLM_NORMALIZE=1 \
      af_dispatch "$raw" "$fallback" "$severity" "$topic" 2>>"${LOG:-/dev/null}")" || rc=$?
    rc="${rc:-0}"
    [ -n "$receipt" ] && notify_routing_log "$receipt"
    [ "$rc" -eq 0 ] || notify_routing_log "WARN: governed estate notification returned rc=$rc for topic=$topic"
  else
    notify_routing_log "WARN: skipped estate notification topic=$topic (shared seam unavailable)"
  fi
  return 0
}
