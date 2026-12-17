"""Hermetic process proofs; never load the operator's brain or credentials."""

import contextlib
import importlib.util
import io
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest


HERE = Path(__file__).resolve().parent


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


proof = load("proof", "runtime-proof.py")
guard = load("guard", "c8-mcp.py")
entry = load("entry", "nightly-entry.py")


def record(date="2026-09-08"):
    return {"date": date, "window": {"start": date, "end": "2026-09-09"}, "mode": "auto",
            "govern": {"ingested": 1, "promoted": 1, "rejected": 0, "duplicates": 0,
                       "flagged": 0, "indexUpdated": True}, "audit_verify": "intact"}


class NightlyTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="nightly-test-")
        self.root = Path(self.temp.name)
        self.skill = self.root / ".claude/skills/teamkb-compile"
        (self.skill / "scripts").mkdir(parents=True)
        (self.skill / "methodology").mkdir()
        self.decisions = self.skill / "methodology/decisions.jsonl"
        self.decisions.write_text("")
        self.native = self.root / "native.py"
        self.native.write_text('''import json,sys
for line in sys.stdin:
 m=json.loads(line)
 if "id" not in m:continue
 if m.get("method")=="initialize":result={"protocolVersion":"2024-11-05","capabilities":{},"serverInfo":{"name":"fixture","version":"1"}}
 else:result={"content":[{"type":"text","text":json.dumps({"ok":True,"totalEvents":10,"tamperSignatures":0,"anchorBreaks":0,"anchorCount":2,"chainForks":0})}]}
 print(json.dumps({"jsonrpc":"2.0","id":m["id"],"result":result}),flush=True)
''')
        self.config = self.skill / "scripts/brain-mcp-config.json"
        self.config.write_text(json.dumps({"mcpServers": {"governed-brain": {
            "command": "python3", "args": [str(self.native)]}}}))
        self.preflight = self.root / "preflight.sh"
        self.preflight.write_text("#!/bin/sh\nexit 0\n")
        self.gate = self.root / "gate.sh"
        self.gate.write_text("""#!/usr/bin/env bash
python3 -c 'import hashlib,json,sys; row=json.loads(sys.stdin.readline()); open(sys.argv[1],"a").write(json.dumps({"decision":"pass","sink":"brain-ingest","content_sha256":hashlib.sha256(row["text"].encode()).hexdigest()})+"\\n"); print(json.dumps(row))' "$2"
""")
        self.agent = self.root / "agent"
        self.agent.write_text('''#!/usr/bin/env python3
import datetime,json,os,pathlib,sys
p=pathlib.Path(os.environ["HOME"])
with (p/"agent-argv").open("a") as f:f.write(json.dumps(sys.argv[1:])+"\\n")
(p/"agent-ran").write_text(json.dumps({k:os.environ.get(k) for k in ("ANTHROPIC_BASE_URL","ANTHROPIC_API_KEY","CLAUDE_CODE_OAUTH_TOKEN")}))
if os.environ.get("FIXTURE_OUTCOME")=="success":
 record=json.loads(os.environ["FIXTURE_RECORD"])
 if os.environ.get("FIXTURE_DYNAMIC_DATE"):
  date=os.environ["TEAMKB_COMPILE_DATE"];record.update(date=date,window={"start":date,"end":(datetime.date.fromisoformat(date)+datetime.timedelta(days=1)).isoformat()})
 with (p/".claude/skills/teamkb-compile/methodology/decisions.jsonl").open("a") as f:f.write(json.dumps(record)+"\\n")
''')
        self.agent.chmod(0o755)
        self.heal = self.root / "bbb-reindex-heal.sh"
        self.heal.write_text("#!/bin/sh\necho heal-ran >> \"$HOME/heal-ran\"\nexit 0\n")
        self.heal.chmod(0o755)
        self.env = os.environ.copy()
        self.env.update(HOME=str(self.root), TEAMKB_HOME=str(self.root / ".teamkb"),
                        TEAMKB_COMPILE_DATE="2026-09-08", TEAMKB_COMPILE_MODE="auto",
                        TEAMKB_COMPILE_SCRATCH=str(self.root / "scratch"),
                        TEAMKB_C8_PREFLIGHT=str(self.preflight), TEAMKB_C8_GATE=str(self.gate),
                        MINIMAX_API_KEY="fixture-key-never-log", MINIMAX_SOPS_FILE=str(self.root / "absent"),
                        CLAUDE_BIN=str(self.agent), TEAMKB_AGENT="minimax", TEAMKB_COMPILE_TIMEOUT="5",
                        TEAMKB_CAPTURE_POLICY="intent-os",
                        FIXTURE_RECORD=json.dumps(record()), CLAUDE_CODE_OAUTH_TOKEN="expired-fixture",
                        BBB_REINDEX_HEAL_BIN=str(self.heal))

    def tearDown(self):
        self.temp.cleanup()

    def run_wrapper(self):
        return subprocess.run(["bash", str(HERE / "teamkb-compile-daily.sh")], env=self.env,
                              capture_output=True, text=True, timeout=15)

    def phase_agent(self, phases, fail=False):
        original = self.agent.read_text()
        code = "import subprocess,sys\nassert os.environ.get('TEAMKB_PHASE_WRAPPED') == '1'\n"
        code += "for phase in " + repr(phases) + ":\n"
        code += ' subprocess.run(["python3", os.environ["TEAMKB_PHASE_HELPER"], "phase", "--phase", phase], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n'
        if fail:
            code += "sys.exit(17)\n"
        self.agent.write_text(original.replace("p=pathlib.Path", code + "p=pathlib.Path"))

    def phase_rows(self):
        log = self.root / ".local/state/teamkb-compile-daily/run-2026-09-08.log"
        return [json.loads(line[len("BBB_PHASE "):]) for line in log.read_text().splitlines()
                if line.startswith("BBB_PHASE ")]

    def test_phase_log_survives_suppressed_tool_stdout_for_both_agents(self):
        self.phase_agent(list(proof.PHASES))
        for agent in ("claude", "minimax"):
            with self.subTest(agent=agent):
                self.env["TEAMKB_AGENT"] = agent
                result = self.run_wrapper()
                self.assertNotEqual(result.returncode, 0)  # markers cannot prove outcome
                rows = self.phase_rows()[-8:]
                self.assertEqual([r.get("phase") for r in rows[1:-1]], list(proof.PHASES))
                self.assertEqual({r["attempt"] for r in rows}, {rows[0]["attempt"]})
                self.assertTrue(rows[-1]["sequence_ok"])
                self.assertEqual(rows[-1]["missing"], [])
                self.assertEqual(rows[0]["artifacts"]["decisions"], str(self.decisions))
                self.assertTrue(all(r["source"] == "agent_reported" for r in rows[1:-1]))
                self.assertTrue(all(r["attribution"] == "unverified" for r in rows))
        starts = [r for r in self.phase_rows() if r["event"] == "start"]
        self.assertEqual(len({r["attempt"] for r in starts}), 2)
        self.assertNotIn("fixture-key-never-log", json.dumps(self.phase_rows()))

    def test_phase_log_bisects_failure_and_distinguishes_retry(self):
        self.phase_agent(["setup", "gather", "distill"], fail=True)
        for _ in range(2):
            result = self.run_wrapper()
            self.assertNotEqual(result.returncode, 0)
        ends = [r for r in self.phase_rows() if r["event"] == "end"]
        self.assertEqual(len(ends), 2)
        self.assertNotEqual(ends[0]["attempt"], ends[1]["attempt"])
        for row in ends:
            self.assertEqual(row["last_entered"], "distill")
            self.assertEqual(row["missing"], ["govern", "audit", "digest"])
            self.assertFalse(row["sequence_ok"])

    def test_phase_log_reports_wrong_order_and_missing_markers(self):
        self.phase_agent(["gather", "setup", "setup"])
        self.run_wrapper()
        rows = self.phase_rows()
        self.assertTrue(all(not r["sequence_ok"] for r in rows if r["event"] == "phase"))
        self.assertFalse(rows[-1]["sequence_ok"])
        self.assertIn("distill", rows[-1]["missing"])

    def test_phase_helper_refuses_missing_context_and_unavailable_log(self):
        env = {"PATH": "/usr/bin:/bin"}
        helper = ["python3", str(HERE / "runtime-proof.py"), "phase", "--phase", "setup"]
        missing = subprocess.run(helper, env=env, capture_output=True, text=True)
        self.assertNotEqual(missing.returncode, 0)
        self.assertIn("phase logging unavailable", missing.stderr)
        env.update({"TEAMKB_PHASE_" + k: v for k, v in {
            "LOG": str(self.root / "absent.log"), "ATTEMPT": "a" * 32,
            "DATE": "2026-09-08", "MODE": "auto", "DECISIONS": str(self.decisions),
            "DIGEST": str(self.root / "digest.md"), "RECEIPTS": str(self.root / "receipts.jsonl")}.items()})
        unavailable = subprocess.run(helper, env=env, capture_output=True, text=True)
        self.assertNotEqual(unavailable.returncode, 0)
        self.assertFalse((self.root / "absent.log").exists())
        invalid = subprocess.run(helper[:-1] + ["secret-payload"], env=env, capture_output=True, text=True)
        self.assertNotEqual(invalid.returncode, 0)
        self.assertFalse((self.root / "absent.log").exists())

    def mode_probe(self, history, state=None, override=None, soak="3", verified_history=False,
                   dry_run=False, raw_tail="", already_verified=False):
        """Stop at a deliberately denied fixture preflight, before model/MCP work."""
        self.decisions.write_text("".join(json.dumps(row) + "\n" for row in history) + raw_tail)
        mode_file = self.root / ".local/state/teamkb-compile-daily/mode"
        mode_file.parent.mkdir(parents=True, exist_ok=True)
        if state is not None:
            mode_file.write_text(state + "\n")
        if verified_history:
            for row in history:
                date = row.get("date") if isinstance(row, dict) else None
                if not isinstance(date, str):
                    continue
                try:
                    digest = proof.decision_hash(self.decisions, date, "digest")
                except (ValueError, TypeError):
                    continue
                if digest:
                    (mode_file.parent / f"verified-{date}.json").write_text(json.dumps({
                        "event": "compile_verified", "date": date, "mode": "digest",
                        "decision_sha256": digest, "audit": {"ok": True}}))
        self.preflight.write_text("#!/bin/sh\nexit 23\n")
        env = {"HOME": str(self.root), "PATH": "/usr/bin:/bin", "LANG": "C",
               "TEAMKB_HOME": str(self.root / ".teamkb"),
               "TEAMKB_COMPILE_DATE": "2026-09-08",
               "TEAMKB_COMPILE_SCRATCH": str(self.root / "scratch"),
               "TEAMKB_C8_PREFLIGHT": str(self.preflight),
               "TEAMKB_C8_GATE": str(self.gate),
               "TEAMKB_COMPILE_SOAK_NIGHTS": soak,
               "TEAMKB_ALERT_FLOOR": str(self.root / "absent-alert-floor.sh"),
               "MINIMAX_API_KEY": "fixture-key-never-log",
               "MINIMAX_SOPS_FILE": str(self.root / "absent"),
               "CLAUDE_BIN": str(self.agent), "TEAMKB_AGENT": "minimax",
               "TEAMKB_CAPTURE_POLICY": "intent-os"}
        if override is not None:
            env["TEAMKB_COMPILE_MODE"] = override
        if dry_run:
            env["TEAMKB_COMPILE_DRYRUN"] = "1"
        result = subprocess.run(["bash", str(HERE / "teamkb-compile-daily.sh")],
                                env=env, capture_output=True, text=True, timeout=10)
        if already_verified:
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertIn("Audit record already exists", result.stdout)
        else:
            self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
            self.assertIn("C8-live preflight failed", result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        return result, mode_file

    def test_failed_digest_rows_do_not_graduate(self):
        history = [{"date": f"2026-09-0{n}", "mode": "digest", "error": "provider"}
                   for n in (1, 2, 3)]
        result, mode_file = self.mode_probe(history)
        self.assertIn("mode=digest", result.stdout)
        self.assertNotIn("SELF-GRADUATED", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "digest")

    @staticmethod
    def digest_outcome(date):
        end = (dt.date.fromisoformat(date) + dt.timedelta(days=1)).isoformat()
        return {"date": date, "window": {"start": date, "end": end},
                "mode": "digest", "govern": None, "candidates": []}

    def test_run_deadline_outlasts_the_agent_run(self):
        self.assertEqual(entry.resolve_run_timeout({}), 3600)  # 1800 + 900 + 900
        self.assertEqual(entry.resolve_run_timeout({"TEAMKB_COMPILE_TIMEOUT": "4500"}), 6300)
        self.assertEqual(entry.resolve_run_timeout({"TEAMKB_COMPILE_TIMEOUT": "600", "TEAMKB_REVIEW_TIMEOUT": "60"}), 3000)
        self.assertEqual(entry.resolve_run_timeout({"TEAMKB_COMPILE_TIMEOUT": "4500", "TEAMKB_COMPILE_RUN_TIMEOUT": "6300"}), 6300)
        with self.assertRaises(ValueError):  # exactly agent + review leaves no margin for the gate
            entry.resolve_run_timeout({"TEAMKB_COMPILE_TIMEOUT": "4500", "TEAMKB_COMPILE_RUN_TIMEOUT": "5400"})
        with self.assertRaises(ValueError):  # the 2026-12-02 shape: outer 3000 below agent 4500
            entry.resolve_run_timeout({"TEAMKB_COMPILE_TIMEOUT": "4500", "TEAMKB_COMPILE_RUN_TIMEOUT": "3000"})
        with self.assertRaises(ValueError):
            entry.resolve_run_timeout({"TEAMKB_COMPILE_RUN_TIMEOUT": "0"})
        self.assertEqual(entry.resolve_run_timeout({"TEAMKB_COMPILE_TIMEOUT": "60", "TEAMKB_COMPILE_RUN_TIMEOUT": "1",
                                                    "TEAMKB_COMPILE_RUN_TIMEOUT_UNSAFE": "1"}), 1)

    def test_mode_resolution_default_state_and_override(self):
        for state, override, expected, source in (
                (None, None, "digest", "default(seeded)"),
                ("auto", None, "auto", "state-file"),
                ("digest", "auto", "auto", "env-override"),
                ("auto", "digest", "digest", "env-override"),
                ("invalid", None, "digest", "state-file"),
                ("digest", "invalid", "digest", "env-override")):
            with self.subTest(state=state, override=override):
                mode_file = self.root / ".local/state/teamkb-compile-daily/mode"
                mode_file.unlink(missing_ok=True)
                result, mode_file = self.mode_probe([], state=state, override=override)
                self.assertIn(f"mode={expected} src={source}", result.stdout)
                self.assertEqual(mode_file.read_text().strip(), state or "digest")

    def test_verified_digest_soak_below_at_and_above_threshold(self):
        for count in (2, 3, 4):
            with self.subTest(count=count):
                history = [self.digest_outcome(f"2026-09-0{n}") for n in range(1, count + 1)]
                result, mode_file = self.mode_probe(history, state="digest", verified_history=True)
                mode = "auto" if count >= 3 else "digest"
                self.assertIn(f"mode={mode}", result.stdout)
                self.assertIn(f"soak={count}/3", result.stdout)
                self.assertEqual(mode_file.read_text().strip(), mode)

    def test_repeated_digest_rows_count_as_one_night(self):
        history = [self.digest_outcome("2026-09-01")] * 3
        result, mode_file = self.mode_probe(history, verified_history=True)
        self.assertIn("soak=1/3", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "digest")

    def test_valid_digest_without_verification_is_not_a_clean_night(self):
        history = [self.digest_outcome(f"2026-09-0{n}") for n in (1, 2, 3)]
        result, mode_file = self.mode_probe(history)
        self.assertIn("soak=0/3", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "digest")

    def test_only_completed_valid_error_free_digest_dates_count(self):
        bad_window = self.digest_outcome("2026-09-03")
        bad_window["window"]["end"] = "2026-09-03"
        error = self.digest_outcome("2026-09-04")
        error["error"] = "verification failed"
        history = [self.digest_outcome("2026-09-01"),
                   {"date": "2026-09-02", "mode": "digest", "error": "provider"},
                   bad_window, error, record("2026-09-05"),
                   self.digest_outcome("2026-09-08"), self.digest_outcome("2026-09-09"),
                   {"date": "not-a-date", "mode": "digest", "candidates": []},
                   {"date": 123, "mode": "digest"}, ["not an outcome"]]
        result, mode_file = self.mode_probe(history, verified_history=True,
                                          raw_tail='{broken "mode": "digest"\n', already_verified=True)
        self.assertIn("soak=1/3", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "digest")

    def test_changed_digest_decision_cannot_reuse_earlier_read_proof(self):
        history = [self.digest_outcome(f"2026-09-0{n}") for n in (1, 2, 3)]
        _, mode_file = self.mode_probe(history, state="digest", verified_history=True, dry_run=True)
        history[0]["candidates"] = [{"text": "changed fixture decision"}]
        result, mode_file = self.mode_probe(history, state="digest")
        self.assertIn("soak=2/3", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "digest")

    def test_explicit_digest_override_does_not_graduate_or_overwrite_state(self):
        history = [self.digest_outcome(f"2026-09-0{n}") for n in (1, 2, 3)]
        result, mode_file = self.mode_probe(history, state="digest", override="digest", verified_history=True)
        self.assertIn("mode=digest src=env-override", result.stdout)
        self.assertNotIn("SELF-GRADUATED", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "digest")

    def test_dry_run_does_not_persist_graduation_but_real_probe_does(self):
        history = [self.digest_outcome(f"2026-09-0{n}") for n in (1, 2, 3)]
        result, mode_file = self.mode_probe(history, state="digest", verified_history=True, dry_run=True)
        self.assertIn("graduated=1", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "digest")
        result, mode_file = self.mode_probe(history, verified_history=True)
        self.assertIn("graduated=1", result.stdout)
        self.assertEqual(mode_file.read_text().strip(), "auto")
        result, mode_file = self.mode_probe([])
        self.assertIn("mode=auto src=state-file", result.stdout)
        self.assertNotIn("SELF-GRADUATED", result.stdout)

    def test_dispatch_rejects_invalid_mode_before_starting_agent(self):
        env = {"HOME": str(self.root), "PATH": "/usr/bin:/bin", "TEAMKB_COMPILE_MODE": "invalid"}
        result = subprocess.run(["python3", str(HERE / "nightly-entry.py")], env=env,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 1)
        self.assertIn("invalid or unavailable persistent state", result.stderr)
        self.assertFalse((self.root / "agent-ran").exists())

    def test_exit_zero_without_governed_outcome_is_failure(self):
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("missing or invalid governed outcome", result.stdout)

    def test_completed_outcome_and_live_audit_proof_then_idempotent_replay(self):
        self.env["FIXTURE_OUTCOME"] = "success"
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        receipt = self.root / ".local/state/teamkb-compile-daily/verified-2026-09-08.json"
        self.assertTrue(json.loads(receipt.read_text())["audit"]["ok"])
        before = self.decisions.read_bytes()
        (self.root / "agent-ran").unlink()
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        self.assertEqual(self.decisions.read_bytes(), before)

    def test_reindex_gate_runs_only_after_verified_outcome(self):
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "heal-ran").exists(), result.stdout)
        self.env["FIXTURE_OUTCOME"] = "success"
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertTrue((self.root / "heal-ran").exists(), result.stdout)
        self.assertIn("post-compile retrieval outcome gate PASSED", result.stdout)

    def test_failed_reindex_gate_fails_the_compile(self):
        self.env["FIXTURE_OUTCOME"] = "success"
        self.heal.write_text("#!/bin/sh\nexit 3\n")
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn("post-compile reindex/self-heal gate", result.stdout)

    def test_missing_reindex_gate_fails_closed(self):
        self.env["FIXTURE_OUTCOME"] = "success"
        self.env["BBB_REINDEX_HEAL_BIN"] = str(self.root / "absent-heal.sh")
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("post-compile reindex gate missing or not executable", result.stdout)

    def test_absent_default_reindex_gate_is_skipped_with_a_warning(self):
        # A server without the Registrar wrapper can compile; the digest says so.
        self.env["FIXTURE_OUTCOME"] = "success"
        del self.env["BBB_REINDEX_HEAL_BIN"]
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("post-compile retrieval outcome gate not installed", result.stdout)
        self.assertFalse((self.root / "heal-ran").exists())

    def test_installed_default_reindex_gate_still_gates(self):
        self.env["FIXTURE_OUTCOME"] = "success"
        del self.env["BBB_REINDEX_HEAL_BIN"]
        (self.root / "bin").mkdir()
        default = self.root / "bin/bbb-reindex-heal.sh"
        default.write_text("#!/bin/sh\nexit 3\n")
        default.chmod(0o755)
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn("post-compile reindex/self-heal gate", result.stdout)

    def fake_mailer(self):
        script = self.root / "send.cjs"
        script.write_text("require('fs').appendFileSync(process.env.HOME + '/mail', "
                          "JSON.stringify(process.argv.slice(2)) + '\\n')\n")
        self.env["TEAMKB_EMAIL_SCRIPT"] = str(script)
        return self.root / "mail"

    def test_email_is_off_unless_a_recipient_is_set(self):
        mail = self.fake_mailer()
        self.env["FIXTURE_OUTCOME"] = "success"
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("email: off (TEAMKB_EMAIL_TO not set)", result.stdout)
        self.assertFalse(mail.exists())

    def test_email_goes_to_the_configured_recipient(self):
        mail = self.fake_mailer()
        self.env.update(FIXTURE_OUTCOME="success", TEAMKB_EMAIL_TO="ops@example.test")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        sent = [json.loads(line) for line in mail.read_text().splitlines()]
        self.assertEqual(len(sent), 1)
        self.assertEqual(sent[0][:2], ["--to", "ops@example.test"])

    def test_review_is_skipped_without_a_team_brain_url(self):
        self.env.update(FIXTURE_OUTCOME="success", TEAMKB_REVIEW_AGENT_TOKEN="fixture-review-token")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("inbox review SKIPPED — TEAMKB_REVIEW_API_URL is not set", result.stdout)
        calls = (self.root / "agent-argv").read_text()
        self.assertNotIn("/teamkb-review", calls)

    def test_claude_review_runs_the_configured_binary(self):
        # A bare `claude` first on PATH must never be what runs the review.
        bare = self.root / ".local/bin/claude"
        bare.parent.mkdir(parents=True)
        bare.write_text("#!/bin/sh\necho bare >> \"$HOME/bare-claude-ran\"\n")
        bare.chmod(0o755)
        config = self.root / ".claude/skills/teamkb-review/scripts/review-mcp-config.json"
        config.parent.mkdir(parents=True)
        config.write_text("{}")
        self.env.update(FIXTURE_OUTCOME="success", TEAMKB_AGENT="claude",
                        TEAMKB_REVIEW_API_URL="http://127.0.0.1:9",
                        TEAMKB_REVIEW_AGENT_TOKEN="fixture-review-token")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertFalse((self.root / "bare-claude-ran").exists(), result.stdout)
        calls = [json.loads(line) for line in (self.root / "agent-argv").read_text().splitlines()]
        review = [c for c in calls if c[:2] == ["-p", "/teamkb-review "]]
        self.assertEqual(len(review), 1, calls)
        # The review agent gets an enforced allow-list, never blanket approval.
        self.assertNotIn("--dangerously-skip-permissions", review[0])
        self.assertEqual(review[0][review[0].index("--permission-mode") + 1], "dontAsk")
        allowed = review[0][review[0].index("--allowedTools") + 1].split()
        self.assertIn("mcp__governed-brain__brain_hold_recommend", allowed)
        self.assertIn("Bash(echo:*)", allowed)
        self.assertFalse([t for t in allowed if t in ("Bash", "Write", "Edit") or t.startswith("Bash(node")])

    def test_success_alert_mentions_graduation_only_when_it_happened(self):
        lib = self.root / "alert-floor.sh"
        lib.write_text('af_dispatch() { printf "%s|%s\\n" "$4" "$2" >> "$HOME/alerts"; }\n')
        self.env.update(FIXTURE_OUTCOME="success", TEAMKB_ALERT_FLOOR=str(lib))
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        alerts = (self.root / "alerts").read_text()
        self.assertIn("completed for 2026-09-08 in auto mode.", alerts)
        self.assertNotIn("graduated", alerts)

    def _alert_command(self, rc=0):
        cmd = self.root / "alert-cmd.sh"
        cmd.write_text('#!/bin/sh\nprintf "%s|%s|%s\\n" "$1" "$2" "$3" >> "$HOME/alert-cmd"\n'
                       f'exit {rc}\n')
        cmd.chmod(0o755)
        floor = self.root / "alert-floor.sh"
        floor.write_text('af_dispatch() { echo floor >> "$HOME/floor-called"; }\n')
        self.env.update(TEAMKB_ALERT_CMD=str(cmd), TEAMKB_ALERT_FLOOR=str(floor))

    def test_alert_command_receives_the_status_alert_instead_of_the_floor(self):
        self._alert_command()
        self.env.update(FIXTURE_OUTCOME="success")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        alerts = (self.root / "alert-cmd").read_text().splitlines()
        self.assertEqual(len(alerts), 1, alerts)
        self.assertTrue(alerts[0].startswith("info|sys-automation|2026-09-08: teamkb-compile auto OK"), alerts)
        self.assertFalse((self.root / "floor-called").exists())

    def test_alert_command_receives_an_early_abort_as_critical(self):
        self._alert_command()
        self.gate.unlink()
        self.assertEqual(self.run_wrapper().returncode, 2)
        alerts = (self.root / "alert-cmd").read_text()
        self.assertIn("critical|sys-incidents|teamkb-compile aborted early", alerts)
        self.assertFalse((self.root / "floor-called").exists())

    def test_refusing_alert_command_is_logged_and_does_not_fail_the_run(self):
        self._alert_command(rc=1)
        self.env.update(FIXTURE_OUTCOME="success")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        logs = "".join(p.read_text() for p in (self.root / ".local/state/teamkb-compile-daily").glob("*.log"))
        self.assertIn("WARN: the alert command did not accept topic=sys-automation (rc=1)", logs)

    def test_expired_oauth_is_not_passed_to_configured_minimax(self):
        self.run_wrapper()
        child_env = json.loads((self.root / "agent-ran").read_text())
        self.assertEqual(child_env["CLAUDE_CODE_OAUTH_TOKEN"], "")
        self.assertEqual(child_env["ANTHROPIC_API_KEY"], "fixture-key-never-log")
        for path in (self.root / ".local/state/teamkb-compile-daily").glob("*.log"):
            self.assertNotIn("fixture-key-never-log", path.read_text())

    def test_missing_key_never_silently_uses_expired_claude(self):
        self.env.pop("MINIMAX_API_KEY")
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "agent-ran").exists())

    def test_c8_preflight_failure_prevents_agent(self):
        self.preflight.write_text("#!/bin/sh\nexit 2\n")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())

    def _config_with_settings(self):
        self.config.write_text(json.dumps({"mcpServers": {"governed-brain": {
            "command": "python3", "args": ["${FIXTURE_NATIVE}"],
            "env": {"TEAMKB_TENANT_ID": "${TEAMKB_TENANT_ID}"}}}}))
        self.env.update(FIXTURE_NATIVE=str(self.native))

    def test_unset_tenant_in_the_mcp_config_stops_the_run_before_the_agent(self):
        self._config_with_settings()
        self.env.pop("TEAMKB_TENANT_ID", None)
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 78, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        logs = "".join(p.read_text() for p in (self.root / ".local/state/teamkb-compile-daily").glob("*.log"))
        self.assertIn("uses TEAMKB_TENANT_ID, which is not set", logs)

    def test_mcp_config_settings_resolve_from_the_environment(self):
        self._config_with_settings()
        self.env.update(TEAMKB_TENANT_ID="acme", FIXTURE_OUTCOME="success")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertTrue((self.root / "agent-ran").exists())

    def test_native_config_expands_set_values_and_refuses_unset_ones(self):
        module = guard
        self._config_with_settings()
        os.environ["FIXTURE_NATIVE"] = "/opt/brain.cjs"
        os.environ["TEAMKB_TENANT_ID"] = "acme"
        try:
            command, env = module.native_config(self.config)
            self.assertEqual(command, ["python3", "/opt/brain.cjs"])
            self.assertEqual(env["TEAMKB_TENANT_ID"], "acme")
            del os.environ["TEAMKB_TENANT_ID"]
            with self.assertRaisesRegex(ValueError, "TEAMKB_TENANT_ID"):
                module.native_config(self.config)
        finally:
            os.environ.pop("FIXTURE_NATIVE", None)
            os.environ.pop("TEAMKB_TENANT_ID", None)

    def test_unset_agent_stops_the_run_before_any_provider_is_called(self):
        self.env.pop("TEAMKB_AGENT", None)
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 78, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        logs = "".join(p.read_text() for p in (self.root / ".local/state/teamkb-compile-daily").glob("*.log"))
        self.assertIn("TEAMKB_AGENT is not set", logs)

    def test_a_missing_chosen_agent_is_never_swapped_for_another_provider(self):
        # The fixture agent is CLAUDE_BIN; choosing grok with no grok binary must stop,
        # not quietly hand the day's material to claude.
        self.env.update(TEAMKB_AGENT="grok", GROK_BIN=str(self.root / "absent-grok"))
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        logs = "".join(p.read_text() for p in (self.root / ".local/state/teamkb-compile-daily").glob("*.log"))
        self.assertIn("TEAMKB_AGENT=grok but no grok binary", logs)
        self.assertNotIn("falling back", logs)

    def test_missing_capture_gate_prevents_agent(self):
        self.gate.unlink()
        self.assertEqual(self.run_wrapper().returncode, 2)
        self.assertFalse((self.root / "agent-ran").exists())

    # ── Capture policy selection and the bundled default gate ────────────────
    def bundled_env(self):
        self.env.pop("TEAMKB_C8_PREFLIGHT")
        self.env.pop("TEAMKB_C8_GATE")
        self.env["TEAMKB_CAPTURE_POLICY"] = "bundled"

    def run_log(self):
        return (self.root / ".local/state/teamkb-compile-daily/run-2026-09-08.log").read_text()

    def test_bundled_policy_runs_behind_the_shipped_gate(self):
        self.bundled_env()
        self.env["FIXTURE_OUTCOME"] = "success"
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue((self.root / "agent-ran").exists())
        log = self.run_log()
        self.assertIn("capture policy: bundled", log)
        self.assertIn("default-capture-preflight: enforcing", log)
        config = json.loads((self.root / ".local/state/teamkb-compile-daily/c8-mcp-2026-09-08.json").read_text())
        args = config["mcpServers"]["governed-brain"]["args"]
        self.assertEqual(args[args.index("--gate") + 1], str(HERE / "default-capture-gate.sh"))

    def test_unset_capture_policy_stops_before_the_agent(self):
        self.env.pop("TEAMKB_CAPTURE_POLICY")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 78, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        self.assertIn("TEAMKB_CAPTURE_POLICY is not set", self.run_log())

    def test_no_policy_install_and_no_choice_stops_before_the_agent(self):
        # intent-os is chosen but this HOME has no install, so the run must stop
        # rather than fall back to the bundled gate on its own.
        self.env.pop("TEAMKB_C8_PREFLIGHT")
        self.env.pop("TEAMKB_C8_GATE")
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        self.assertIn("capture policy: intent-os", self.run_log())
        self.assertIn("C8-live preflight script missing", self.run_log())

    def test_unknown_capture_policy_stops_before_the_agent(self):
        self.env["TEAMKB_CAPTURE_POLICY"] = "permissive"
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        self.assertIn("TEAMKB_CAPTURE_POLICY must be intent-os or bundled", self.run_log())

    def test_bundled_preflight_tests_the_gate_the_run_will_use(self):
        # The fixture gate passes everything. Named as the run's gate, it must
        # fail the bundled preflight, so no run starts behind a gate that
        # refuses nothing.
        self.bundled_env()
        self.env["TEAMKB_C8_GATE"] = str(self.gate)
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertFalse((self.root / "agent-ran").exists())
        self.assertIn("NOT ENFORCING", self.run_log())

    def test_bundled_gate_meets_the_capture_contract(self):
        gate = str(HERE / "default-capture-gate.sh")
        receipts = self.root / "bundled-receipts.jsonl"
        self.assertEqual(guard.authorize_capture(
            {"title": "deploy note", "content": "moved the backend to the new host on Tuesday"},
            gate, str(receipts)), (True, "accepted"))
        key = "gh" + "p_" + "B" * 36
        self.assertEqual(guard.authorize_capture({"content": f"use token {key} for deploys"},
                                                 gate, str(receipts)), (False, "policy-rejected"))
        rows = [json.loads(line) for line in receipts.read_text().splitlines()]
        self.assertEqual([row["decision"] for row in rows], ["pass", "reject"])
        self.assertEqual(rows[1]["rules"], ["github-token"])
        self.assertNotIn(key, receipts.read_text())
        self.assertNotIn("Tuesday", receipts.read_text())
        self.assertEqual(os.stat(receipts).st_mode & 0o777, 0o600)

    def test_bundled_gate_refuses_each_credential_shape(self):
        gate = str(HERE / "default-capture-gate.sh")
        samples = {
            "private-key-block": "-----BEGIN RSA PRIVATE" + " KEY-----",
            "aws-access-key": "AKIA" + "ABCDEFGHIJKLMNOP",
            "llm-provider-key": "sk-" + "a1B2" * 6,
            "slack-token": "xox" + "b-1234567890-abcdef",
            "google-api-key": "AIza" + "C" * 35,
            "stripe-key": "sk_" + "live_" + "D" * 20,
            "npm-token": "npm_" + "E" * 36,
            "age-secret-key": "AGE-SECRET-" + "KEY-1" + "F" * 30,
            "json-web-token": "eyJ" + "a" * 12 + ".eyJ" + "b" * 12 + "." + "c" * 12,
            "bearer-header": "Authorization: Bearer " + "g" * 24,
            "credential-in-url": "postgres://admin:" + "hunter22" + "@db.example.invalid/x",
            "secret-assignment": "API_KEY=" + "q7w8e9r0t1y2",
            "secret-in-prose": "the pass" + "word is swordfish99",
        }
        for rule, text in samples.items():
            with self.subTest(rule=rule):
                receipts = self.root / f"r-{rule}.jsonl"
                self.assertEqual(guard.authorize_capture({"content": f"note: {text}"}, gate, str(receipts)),
                                 (False, "policy-rejected"))
                self.assertIn(rule, json.loads(receipts.read_text())["rules"])
        for harmless in ("token budget was 4000 per call", "password: $DB_PASSWORD from the env",
                         "api_key=<your key here>", "the password policy needs 12 characters"):
            with self.subTest(harmless=harmless):
                self.assertEqual(guard.authorize_capture({"content": harmless}, gate,
                                                         str(self.root / "harmless.jsonl")), (True, "accepted"))

    def test_bundled_gate_fails_closed_on_bad_input(self):
        gate = str(HERE / "default-capture-gate.sh")
        for stdin in ("not json\n", json.dumps({"text": 7}) + "\n", json.dumps({"other": "x"}) + "\n"):
            with self.subTest(stdin=stdin):
                result = subprocess.run(["bash", gate, "--receipts", str(self.root / "bad.jsonl")],
                                        input=stdin, capture_output=True, text=True, timeout=10)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(result.stdout, "")
                self.assertNotIn("not json", result.stderr)
        missing = subprocess.run(["bash", gate], input="", capture_output=True, text=True, timeout=10)
        self.assertEqual(missing.returncode, 2)

    def test_failed_old_record_does_not_poison_retry(self):
        self.decisions.write_text(json.dumps({"date": "2026-09-08", "mode": "auto", "error": "provider"}) + "\n")
        self.env["FIXTURE_OUTCOME"] = "success"
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(len(self.decisions.read_text().splitlines()), 2)

    def test_capture_policy_rejection_cannot_be_forwarded(self):
        self.gate.write_text("#!/bin/sh\ncat >/dev/null\n")
        self.assertEqual(guard.authorize_capture({"content": "fixture"}, str(self.gate), str(self.root / "receipt")),
                         (False, "policy-rejected"))

    def test_capture_policy_failure_is_closed(self):
        self.gate.write_text("#!/bin/sh\ncat\nexit 2\n")
        self.assertEqual(guard.authorize_capture({"content": "fixture"}, str(self.gate), str(self.root / "receipt")),
                         (False, "policy-unavailable"))

    def test_capture_policy_checks_exact_whole_candidate(self):
        self.assertEqual(guard.authorize_capture({"title": "fixture", "content": "allowed", "filePaths": ["fixture"]},
                                                str(self.gate), str(self.root / "receipt")), (True, "accepted"))
        self.gate.write_text("#!/bin/sh\nprintf '%s\\n' '{\"text\":\"different\"}'\n")
        self.assertFalse(guard.authorize_capture({"content": "original"}, str(self.gate), str(self.root / "receipt"))[0])

    def test_capture_requires_new_matching_policy_receipt(self):
        receipt = self.root / "receipt"
        self.gate.write_text("#!/bin/sh\ncat\n")
        for prior in (None, {"decision": "pass", "sink": "brain-ingest", "content_sha256": "unrelated"}):
            if prior:
                receipt.write_text(json.dumps(prior) + "\n")
            self.assertEqual(guard.authorize_capture({"content": "fixture"}, str(self.gate), str(receipt)),
                             (False, "policy-receipt-unavailable"))

    def test_changed_verified_decision_cannot_be_silently_recertified(self):
        self.env["FIXTURE_OUTCOME"] = "success"
        self.assertEqual(self.run_wrapper().returncode, 0)
        receipt = self.root / ".local/state/teamkb-compile-daily/verified-2026-09-08.json"
        before = receipt.read_bytes()
        changed = record()
        changed["govern"]["promoted"] = 2
        self.decisions.write_text(json.dumps(changed) + "\n")
        (self.root / "agent-ran").unlink()
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(receipt.read_bytes(), before)
        self.assertFalse((self.root / "agent-ran").exists())

    def test_tamper_or_stale_index_is_not_a_success_record(self):
        row = record()
        self.assertTrue(proof.valid_record(row, "2026-09-08", "auto"))
        row["audit_verify"] = "tamper detected"
        self.assertFalse(proof.valid_record(row, "2026-09-08", "auto"))
        row["audit_verify"] = "intact"
        row["govern"]["indexUpdated"] = False
        self.assertFalse(proof.valid_record(row, "2026-09-08", "auto"))

    def test_real_stdio_proxy_never_forwards_denied_capture_or_transition(self):
        seen = self.root / "seen.jsonl"
        self.native.write_text('''import json,sys
from pathlib import Path
for line in sys.stdin:
 m=json.loads(line)
 with Path(sys.argv[1]).open("a") as f:f.write(line)
 print(json.dumps({"jsonrpc":"2.0","id":m["id"],"result":{"content":[{"type":"text","text":"native accepted"}]}}),flush=True)
''')
        self.config.write_text(json.dumps({"mcpServers": {"governed-brain": {
            "command": "python3", "args": [str(self.native), str(seen)]}}}))
        self.gate.write_text("#!/bin/sh\ncat >/dev/null\n")
        messages = [{"jsonrpc": "2.0", "id": n, "method": "tools/call", "params": {
            "name": name, "arguments": {"title": "fixture", "content": "do not forward this fixture"}}}
            for n, name in enumerate(("brain_capture", "brain_transition", "brain_status"), 1)]
        result = subprocess.run(["python3", str(HERE / "c8-mcp.py"), "--config", str(self.config),
                                 "--gate", str(self.gate), "--receipts", str(self.root / "receipts")],
                                input="".join(json.dumps(message) + "\n" for message in messages),
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        forwarded = [json.loads(line) for line in seen.read_text().splitlines()]
        self.assertEqual([message["params"]["name"] for message in forwarded], ["brain_status"])
        responses = {message["id"]: message for message in map(json.loads, result.stdout.splitlines())}
        self.assertTrue(responses[1]["result"]["isError"])
        self.assertTrue(responses[2]["result"]["isError"])
        self.assertNotIn("do not forward this fixture", result.stdout + result.stderr)

    def test_entry_persists_misses_before_agent_failure(self):
        self.env.pop("TEAMKB_COMPILE_DATE")
        result = subprocess.run(["python3", str(HERE / "nightly-entry.py")], env=self.env,
                                capture_output=True, text=True, timeout=15)
        self.assertNotEqual(result.returncode, 0)
        pending = self.root / ".local/state/teamkb-compile-daily/pending-dates.json"
        original = json.loads(pending.read_text())["pending"]
        self.assertEqual(len(original), 7)
        result = subprocess.run(["python3", str(HERE / "nightly-entry.py")], env=self.env,
                                capture_output=True, text=True, timeout=15)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(json.loads(pending.read_text())["pending"], original)

    def test_entry_bounds_catchup_and_restarts_without_duplicate_dates(self):
        self.env.pop("TEAMKB_COMPILE_DATE")
        self.env.update(FIXTURE_OUTCOME="success", FIXTURE_DYNAMIC_DATE="1", TEAMKB_COMPILE_MAX_DATES="2")
        for expected in (5, 3):
            result = subprocess.run(["python3", str(HERE / "nightly-entry.py")], env=self.env,
                                    capture_output=True, text=True, timeout=15)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            pending = self.root / ".local/state/teamkb-compile-daily/pending-dates.json"
            self.assertEqual(len(json.loads(pending.read_text())["pending"]), expected)
        dates = [row["date"] for row in proof.records(self.decisions)]
        self.assertEqual(len(dates), 4)
        self.assertEqual(len(set(dates)), 4)

    def test_compile_lock_never_takes_brain_writer_lock(self):
        self.env["TEAMKB_COMPILE_DRYRUN"] = "1"
        self.env["TEAMKB_LOCK_WAIT"] = "0"
        self.assertEqual(self.run_wrapper().returncode, 0)
        brain = self.root / ".teamkb"
        self.assertTrue((brain / ".compile.lock").exists())
        self.assertFalse((brain / ".write.lock").exists())
        with (brain / ".compile.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            result = self.run_wrapper()
            self.assertEqual(result.returncode, 0)
            self.assertIn("skipping this compile run", result.stdout)
            with (brain / ".write.lock").open("a") as writer:
                fcntl.flock(writer, fcntl.LOCK_EX | fcntl.LOCK_NB)

    def test_crash_after_decision_before_proof_recovers_without_recapture(self):
        self.decisions.write_text(json.dumps(record()) + "\n")
        log_dir = self.root / ".local/state/teamkb-compile-daily"
        self.assertFalse(proof.verified(self.decisions, "2026-09-08", "auto", log_dir))
        before = self.decisions.read_bytes()
        result = self.run_wrapper()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertTrue(proof.verified(self.decisions, "2026-09-08", "auto", log_dir))
        self.assertFalse((self.root / "agent-ran").exists())
        self.assertEqual(self.decisions.read_bytes(), before)

    def test_unverified_decision_with_failed_audit_remains_pending(self):
        self.decisions.write_text(json.dumps(record()) + "\n")
        self.native.write_text(self.native.read_text().replace('"ok":True', '"ok":False'))
        result = self.run_wrapper()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "agent-ran").exists())
        self.assertFalse(proof.verified(self.decisions, "2026-09-08", "auto",
                                        self.root / ".local/state/teamkb-compile-daily"))

    def test_outer_deadline_kills_nested_session_and_releases_lock(self):
        lock = self.root / "deadline.lock"
        child_file = self.root / "stubborn-child.pid"
        stubborn = self.root / "stubborn.py"
        stubborn.write_text("""import fcntl,os,pathlib,signal,sys,time
f=open(sys.argv[1],"a");fcntl.flock(f,fcntl.LOCK_EX)
signal.signal(signal.SIGTERM,signal.SIG_IGN)
pathlib.Path(sys.argv[2]).write_text(str(os.getpid()))
while True:time.sleep(1)
""")
        parent = self.root / "parent.py"
        parent.write_text("""import signal,subprocess,sys,time
signal.signal(signal.SIGTERM,signal.SIG_IGN)
subprocess.Popen([sys.executable,*sys.argv[1:]],start_new_session=True)
while True:time.sleep(1)
""")
        start = time.monotonic()
        result = entry.run_bounded(["python3", str(parent), str(stubborn), str(lock), str(child_file)],
                                   self.env, seconds=0.5, kill_grace=0.3)
        self.assertEqual(result, 124)
        self.assertLess(time.monotonic() - start, 3)
        self.assertTrue(child_file.exists())
        with lock.open("a") as stream:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        stat = Path(f"/proc/{child_file.read_text()}/stat")
        self.assertTrue(not stat.exists() or stat.read_text().rsplit(") ", 1)[1].split()[0] == "Z")

    def test_normal_wrapper_exit_reaps_earlier_orphaned_session(self):
        lock = self.root / "orphan.lock"
        ready = self.root / "orphan.pid"
        stubborn = self.root / "orphan.py"
        stubborn.write_text("""import fcntl,os,pathlib,signal,sys,time
f=open(sys.argv[1],"a");fcntl.flock(f,fcntl.LOCK_EX)
signal.signal(signal.SIGTERM,signal.SIG_IGN)
pathlib.Path(sys.argv[2]).write_text(str(os.getpid()))
while True:time.sleep(1)
""")
        parent = self.root / "orphan-parent.py"
        parent.write_text("""import pathlib,subprocess,sys,time
subprocess.Popen([sys.executable,*sys.argv[1:]],start_new_session=True)
while not pathlib.Path(sys.argv[-1]).exists():time.sleep(.01)
""")
        prior = entry.subreaper()
        result = entry.run_bounded(["python3", str(parent), str(stubborn), str(lock), str(ready)],
                                   self.env, seconds=2, kill_grace=0.3)
        self.assertEqual(result, 0)
        self.assertEqual(entry.subreaper(), prior)
        with lock.open("a") as stream:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        self.assertFalse(Path(f"/proc/{ready.read_text()}").exists())

    def test_orphan_cleanup_reports_names_and_running_versus_exited(self):
        lock = self.root / "named.lock"
        ready = self.root / "named.pid"
        stubborn = self.root / "named.py"
        stubborn.write_text("""import fcntl,os,pathlib,signal,sys,time
f=open(sys.argv[1],"a");fcntl.flock(f,fcntl.LOCK_EX)
signal.signal(signal.SIGTERM,signal.SIG_IGN)
pathlib.Path(sys.argv[2]).write_text(str(os.getpid()))
while True:time.sleep(1)
""")
        parent = self.root / "named-parent.py"
        # One descendant keeps running; one exits unreaped, so the run adopts it as exited.
        parent.write_text("""import os,pathlib,subprocess,sys,time
subprocess.Popen([sys.executable,*sys.argv[1:]],start_new_session=True)
os.spawnlp(os.P_NOWAIT,"true","true")  # Never waited on: adopted as an exited process.
while not pathlib.Path(sys.argv[-1]).exists():time.sleep(.01)
time.sleep(.2)
""")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            result = entry.run_bounded(["python3", str(parent), str(stubborn), str(lock), str(ready)],
                                       self.env, seconds=5, kill_grace=0.3)
        self.assertEqual(result, 0)
        events = [json.loads(line) for line in out.getvalue().splitlines() if line.startswith("{")]
        cleanup = [event for event in events if event["event"] == "compile_orphan_cleanup"]
        self.assertEqual(len(cleanup), 1)
        report = cleanup[0]
        self.assertEqual(report["process_count"], 2)
        self.assertEqual(report["running"], 1)
        self.assertEqual(report["exited"], 1)
        self.assertEqual(report["by_name"]["true"], 1)
        self.assertEqual(sum(report["by_name"].values()), report["process_count"])
        self.assertNotIn(str(lock), out.getvalue())  # Names only; no command-line arguments.

    def test_summarize_family_orders_by_count_then_name(self):
        seen = {1: ("bd", "Z"), 2: ("dolt", "S"), 3: ("bd", "Z"), 4: ("node", "S"), 5: ("dolt", "S")}
        self.assertEqual(entry.summarize_family(seen),
                         {"running": 3, "exited": 2, "by_name": {"bd": 2, "dolt": 2, "node": 1}})
        self.assertEqual(list(entry.summarize_family(seen)["by_name"]), ["bd", "dolt", "node"])
        self.assertEqual(entry.summarize_family({}), {"running": 0, "exited": 0, "by_name": {}})

    def test_dispatch_deadline_retains_pending_without_verified_receipt(self):
        self.agent.write_text("#!/usr/bin/env python3\nimport time\ntime.sleep(60)\n")
        env = self.env.copy()
        env.pop("TEAMKB_COMPILE_DATE")
        # The outer deadline must fire first; a 1-second deadline is below the floor, so this test uses
        # the explicit test-only override.
        env.update(TEAMKB_COMPILE_RUN_TIMEOUT="1", TEAMKB_COMPILE_TIMEOUT="60", TEAMKB_COMPILE_RUN_TIMEOUT_UNSAFE="1")
        result = subprocess.run(["python3", str(HERE / "nightly-entry.py")], env=env,
                                capture_output=True, text=True, timeout=15)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('"event": "compile_run_deadline"', result.stdout)
        state = self.root / ".local/state/teamkb-compile-daily"
        self.assertEqual(len(json.loads((state / "pending-dates.json").read_text())["pending"]), 7)
        self.assertEqual(list(state.glob("verified-*.json")), [])
        with (self.root / ".teamkb/.compile.lock").open("a") as stream:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)

    def test_outer_deadline_preserves_normal_exit_and_rejects_invalid_limit(self):
        self.assertEqual(entry.run_bounded(["python3", "-c", "raise SystemExit(7)"], self.env, 1), 7)
        env = self.env.copy()
        env["TEAMKB_COMPILE_RUN_TIMEOUT"] = "0"
        result = subprocess.run(["python3", str(HERE / "nightly-entry.py")], env=env,
                                capture_output=True, text=True, timeout=5)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "agent-ran").exists())

    def test_verified_receipt_binds_exact_decision_hash_date_and_mode(self):
        self.env["FIXTURE_OUTCOME"] = "success"
        self.assertEqual(self.run_wrapper().returncode, 0)
        log_dir = self.root / ".local/state/teamkb-compile-daily"
        self.assertTrue(proof.verified(self.decisions, "2026-09-08", "auto", log_dir))
        modified = record()
        modified["govern"]["promoted"] = 2
        self.decisions.write_text(json.dumps(modified) + "\n")
        self.assertFalse(proof.verified(self.decisions, "2026-09-08", "auto", log_dir))
        self.assertFalse(proof.verified(self.decisions, "2026-09-08", "digest", log_dir))


if __name__ == "__main__":
    unittest.main()
