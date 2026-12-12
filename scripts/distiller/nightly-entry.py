#!/usr/bin/env python3
"""Bounded nightly reconciliation over durable pending dates and verified outcomes."""

import datetime as dt
import ctypes
import fcntl
import importlib.util
import json
import signal
import time
import os
from pathlib import Path
import subprocess
import sys


HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("compile_proof", HERE / "runtime-proof.py")
proof = importlib.util.module_from_spec(spec)
spec.loader.exec_module(proof)


def persist(path, dates):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps({"version": 1, "pending": sorted(dates)}) + "\n")
    os.replace(temporary, path)


def process_family(pid):
    """Snapshot Linux child identities, including descendants with their own session."""
    found = {}
    pending = [pid]
    while pending:
        current = pending.pop()
        if current in found:
            continue
        try:
            stat = Path(f"/proc/{current}/stat").read_text().rsplit(") ", 1)[1].split()
            found[current] = stat[19]  # Linux start-time ticks fence PID reuse.
            for children in Path(f"/proc/{current}/task").glob("*/children"):
                pending.extend(int(value) for value in children.read_text().split())
        except (OSError, ValueError, IndexError):
            continue  # A process exited between the snapshot reads.
    return found


def describe_family(pids, seen):
    """Record each owned process's executable name and state the first time it is seen.

    Only the kernel's short command name (/proc/<pid>/stat comm, at most 15 bytes) is read,
    never the command line, so arguments such as tokens or paths cannot reach the log.
    """
    for pid in pids:
        if pid in seen:
            continue
        try:
            text = Path(f"/proc/{pid}/stat").read_text()
            seen[pid] = (text[text.index("(") + 1:text.rindex(")")], text.rsplit(") ", 1)[1].split()[0])
        except (OSError, ValueError, IndexError):
            continue  # Exited and was reaped before it could be described.


def summarize_family(seen):
    """Counts by executable name plus how many were still running versus already exited."""
    by_name = {}
    for name, _state in seen.values():
        by_name[name] = by_name.get(name, 0) + 1
    exited = sum(1 for _name, state in seen.values() if state in ("Z", "X"))
    return {"running": len(seen) - exited, "exited": exited,
            "by_name": dict(sorted(by_name.items(), key=lambda item: (-item[1], item[0])))}


def signal_family(family, sig):
    for pid, started in reversed(list(family.items())):
        try:
            current = Path(f"/proc/{pid}/stat").read_text().rsplit(") ", 1)[1].split()[19]
            if current == started:
                os.kill(pid, sig)
        except (OSError, ValueError, IndexError):
            continue  # Already exited; never signal a reused PID.


def subreaper(enabled=None):
    """Keep orphaned PTY grandchildren owned by this run until they are reaped."""
    libc = ctypes.CDLL(None, use_errno=True)
    value = ctypes.c_int()
    if libc.prctl(37, ctypes.byref(value), 0, 0, 0) != 0:  # PR_GET_CHILD_SUBREAPER
        raise OSError(ctypes.get_errno(), "cannot read child supervision state")
    previous = bool(value.value)
    if enabled is not None and libc.prctl(36, int(enabled), 0, 0, 0) != 0:  # PR_SET_CHILD_SUBREAPER
        raise OSError(ctypes.get_errno(), "cannot establish child supervision")
    return previous


def run_bounded(command, env, seconds, kill_grace=10):
    previous = subreaper(True)
    baseline = process_family(os.getpid())
    child = None
    try:
        child = subprocess.Popen(command, env=env, start_new_session=True)
        timed_out = False
        try:
            result = child.wait(timeout=seconds)
        except subprocess.TimeoutExpired:
            result, timed_out = 124, True

        def owned():
            return {pid: started for pid, started in process_family(os.getpid()).items()
                    if baseline.get(pid) != started}

        # Subreaper adoption includes a grandchild orphaned by an earlier inner
        # timeout, even when the main wrapper subsequently returns normally.
        family = owned()
        seen = {}
        describe_family(family, seen)
        if family:
            if child.returncode is None:
                try:
                    os.killpg(child.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
            signal_family(family, signal.SIGTERM)
            deadline = time.monotonic() + kill_grace
            while time.monotonic() < deadline:
                family.update(owned())
                describe_family(family, seen)
                for pid in family:
                    if pid == child.pid:
                        continue
                    try:
                        os.waitpid(pid, os.WNOHANG)
                    except ChildProcessError:
                        pass  # Still parented inside the owned process tree.
                if not owned():
                    break
                time.sleep(min(0.1, max(0, deadline - time.monotonic())))
            if child.returncode is None:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            signal_family(family, signal.SIGKILL)
            child.wait()
            # Reap adopted descendants; the main child wait alone cannot reap them.
            cleanup_until = time.monotonic() + 1
            while owned() and time.monotonic() < cleanup_until:
                for pid in owned():
                    try:
                        os.waitpid(pid, os.WNOHANG)
                    except ChildProcessError:
                        pass
                time.sleep(0.01)
        if timed_out:
            print(json.dumps({"event": "compile_run_deadline", "timeout_seconds": seconds,
                              "kill_grace_seconds": kill_grace, **summarize_family(seen)}), flush=True)
        elif family:
            print(json.dumps({"event": "compile_orphan_cleanup", "process_count": len(family),
                              **summarize_family(seen)}), flush=True)
        return result
    finally:
        subreaper(previous)


def resolve_run_timeout(env):
    """Outer deadline for the whole wrapper, which must outlast the agent run inside it.

    On 2026-12-02 the crontab raised the agent timeout (TEAMKB_COMPILE_TIMEOUT) to 4500 s while this
    deadline stayed at 3000 s, so the wrapper was killed at 50 minutes, after a successful compile but
    before its post-compile reindex gate. The default now covers the agent and review passes plus a
    15-minute margin, and an explicit deadline below that same floor is refused.
    """
    agent = int(env.get("TEAMKB_COMPILE_TIMEOUT", "1800"))
    review = int(env.get("TEAMKB_REVIEW_TIMEOUT", "900"))
    floor = agent + review + 900
    raw = env.get("TEAMKB_COMPILE_RUN_TIMEOUT")
    run_timeout = int(raw) if raw else max(3000, floor)
    if not 1 <= run_timeout <= 86400:
        raise ValueError("run deadline must be between one and 86400 seconds")
    # TEAMKB_COMPILE_RUN_TIMEOUT_UNSAFE=1 is for deadline-kill tests only: it permits a deadline below
    # the floor so a test can prove the kill path without waiting out a real agent run.
    if run_timeout < floor and env.get("TEAMKB_COMPILE_RUN_TIMEOUT_UNSAFE") != "1":
        raise ValueError(f"TEAMKB_COMPILE_RUN_TIMEOUT={run_timeout} must be at least {floor} "
                         f"(TEAMKB_COMPILE_TIMEOUT={agent} + TEAMKB_REVIEW_TIMEOUT={review} + 900 s for the "
                         "post-compile gate); a shorter deadline can kill the wrapper before that gate")
    return run_timeout


def main():
    os.umask(0o077)
    root = Path(os.environ.get("TEAMKB_COMPILE_LOG_DIR", str(Path.home() / ".local/state/teamkb-compile-daily")))
    root.mkdir(parents=True, exist_ok=True)
    explicit = os.environ.get("TEAMKB_COMPILE_DATE")
    target = explicit or (dt.date.today() - dt.timedelta(days=1)).isoformat()
    date = dt.date.fromisoformat(target)
    if target != date.isoformat() or date >= dt.date.today():
        raise ValueError("target must be a completed calendar day")
    run_timeout = resolve_run_timeout(os.environ)
    if explicit or os.environ.get("TEAMKB_COMPILE_DRYRUN"):
        return run_bounded(["bash", str(HERE / "teamkb-compile-daily.sh")], os.environ.copy(), run_timeout)
    mode_file = root / "mode"
    mode = os.environ.get("TEAMKB_COMPILE_MODE", mode_file.read_text().strip() if mode_file.exists() else "digest")
    if mode not in ("auto", "digest"):
        raise ValueError("invalid compile mode")
    skill_dir = os.environ.get("TEAMKB_SKILL_DIR") or str(Path.home() / ".claude/skills/teamkb-compile")
    decisions = Path(skill_dir) / "methodology/decisions.jsonl"
    pending_file = root / "pending-dates.json"
    limit = int(os.environ.get("TEAMKB_COMPILE_MAX_DATES", "3"))
    if not 1 <= limit <= 7:
        raise ValueError("date limit must be between one and seven")
    with (root / "dispatch.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(json.dumps({"event": "compile_dispatch", "outcome": "already-running"}))
            return 0
        pending = set()
        if pending_file.exists():
            data = json.loads(pending_file.read_text())
            if data.get("version") != 1 or not isinstance(data.get("pending"), list):
                raise ValueError("invalid pending state")
            for item in data["pending"]:
                parsed = dt.date.fromisoformat(item)
                if item != parsed.isoformat() or parsed >= dt.date.today():
                    raise ValueError("invalid pending date")
                pending.add(item)
        # Bootstrap one week only; already-persisted misses survive arbitrarily long outages.
        pending.update((date - dt.timedelta(days=n)).isoformat() for n in range(7))
        pending = {item for item in pending if not proof.verified(decisions, item, mode, root)}
        persist(pending_file, pending)
        ordered = ([target] if target in pending else []) + sorted(pending - {target})
        failure = False
        for item in ordered[:limit]:
            env = os.environ.copy()
            env["TEAMKB_COMPILE_DATE"] = item
            exit_code = run_bounded(["bash", str(HERE / "teamkb-compile-daily.sh")], env, run_timeout)
            # Recheck the business outcome, including a wrapper lock-skip with exit zero.
            if exit_code != 0 or not proof.verified(decisions, item, mode, root):
                failure = True
                break
            pending.remove(item)
            persist(pending_file, pending)
        outcome = "failed" if failure else "partial" if pending else "complete"
        print(json.dumps({"event": "compile_dispatch", "outcome": outcome,
                          "pending_count": len(pending), "limit": limit}))
        return 1 if failure else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, TypeError, KeyError):
        print("compile-dispatch: invalid or unavailable persistent state", file=sys.stderr)
        raise SystemExit(1)
