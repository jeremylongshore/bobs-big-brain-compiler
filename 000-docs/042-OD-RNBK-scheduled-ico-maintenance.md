# Scheduled ICO maintenance

Bob's Big Brain has two independent scheduled knowledge paths. Keep their names and receipts separate:

- `teamkb-compile-daily.sh` is the agent distiller. It turns recent work into governed team-memory proposals through the registrar.
- `ico maintain` is compiler maintenance. It scans registered source mounts, hashes eligible files, ingests deltas, and runs the governed source-scoped summarize and extract passes.

The distiller does not invoke ICO. A successful distiller run is never evidence that the ICO compiler ran.

## Receipt contract

Every `ico maintain` run writes `.ico/maintenance/latest.json` plus a run-addressed receipt under `.ico/maintenance/receipts/`. The terminal status is exactly one of:

- `compiled`: every eligible source reached a compiled or explicit governed-exclusion outcome.
- `partial`: the bounded batch advanced, and the receipt states exactly how many eligible sources remain.
- `verified_noop`: every eligible mounted file is already represented by the same content hash.
- `failure`: the input is stale or missing, a source needs explicit retirement, the spend gate deferred work, the write lock was unavailable, or the compiler failed.

Policy-blocked compensation or PII files are counted separately. They are neither ingest failures nor silent omissions. Validation-rejected sources receive an explicit governed-exclusion marker. A run cannot report `verified_noop` while eligible sources remain. A `running` latest receipt means the prior process died before a terminal receipt and the next run prioritizes its raw paths.

Every receipt declares `compileScope: "mounted-source"`. Accordingly, `compiled` and `verified_noop` are claims about source representation by content hash; they are not claims that the corpus-wide topic, backlink, contradiction, and gap passes were regenerated. Those four passes read the whole compiled corpus and belong to the explicit six-pass operator workflow (`ico compile all`) with a separate cost decision. Scheduled maintenance never changes scope silently on its final backlog batch.

Maintenance processes at most 10 source candidates per run by default (`--max-candidates` or `ICO_MAINTAIN_MAX_CANDIDATES`). Each receipt exposes `progress.eligible`, `selected`, `processed`, `governedExcluded`, `failed`, and `remaining`. A successful partial run is liveness evidence, not a freshness claim.

The wrapper sets each provider call's output ceiling to 16384 tokens (`ICO_MAINTAIN_MAX_TOKENS`, passed to the compiler as `MAX_TOKENS_PER_OPERATION`). MiniMax-M3 is a reasoning model, and its `<think>` block counts against that ceiling. At the compiler's 4096 default, large sources ran out mid-thought. On 2026-12-10 a 40 KB design document spent 3,841 of 4,096 tokens reasoning. The summarize pass rejects any reply the provider cut off at the ceiling as `OUTPUT_TRUNCATED`, never as `EMPTY_OUTPUT`. A recurring `OUTPUT_TRUNCATED` therefore means raise the ceiling, not inspect the source. The model normally stops far below 16384, so typical spend is unchanged. In metered mode, however, the runtime guard prices each call's worst case from this ceiling. At MiniMax-M3 rates, a 16384-token call prices at about USD 0.02, so a metered run stops a few calls sooner at the USD 1 ceiling. It does not refuse every call.

Pre-existing source rows with a matching compiled summary but no `metadata.maintenance` marker remain explicitly counted as `legacyUnchanged`. Maintenance does not rewrite those rows merely to claim scheduler ownership; they become scheduler-tracked only after their source content changes or an operator deliberately re-registers them.

The `inference_operations` ledger records exact input and output usage once per successful provider call. The cost gate projects from that operation history and computes UTC-day retail-equivalent spend from the same rows. Summary planning prices the compiler's documented one-retry maximum per source. Compilation-page `tokens_used` remains page provenance, but it is not summed as provider spend because one multi-page response can stamp the same batch total onto several pages. In the default `metered` billing mode, a second runtime guard refuses the next call when its conservative worst case could cross the daily ceiling.

`--billing-mode unmetered` is an explicit operator decision for an account whose marginal provider usage is not billed per token. It bypasses only the USD stop. Record that decision in the owning Bead or deployment change record; each maintenance receipt then records the mode that was actually applied. The receipt contains `billingMode: "unmetered"`, a null `dailyCeilingUsd`, exact operations and tokens, and the same retail-equivalent cost estimate for observability. The write lock, timeout, deterministic candidate ordering, and `--max-candidates` run bound remain enforced. The wrapper remains metered by default. Set `ICO_BILLING_MODE=unmetered` in the local service environment only after recording the operator decision; use `ICO_DAILY_CEILING_USD` to change the USD 1 ceiling in metered mode.

Historical schema-v2 receipts remain readable: a missing `billingMode` means `metered`, and the numeric `dailyCeilingUsd` is the ceiling that run enforced. Schema v4 adds `scan.counts.retired`, `scan.counts.revived` and `scan.revivedSourceIds` (see § Retiring removed sources). Readers that validate receipt versions must accept v2, v3 and v4 while history is retained.

## Production mounts

Mount dedicated clones of merged `main`, never a shared working tree. A session that switches branches in `~/000-projects/<repo>` would otherwise change what the brain compiles: on 2026-10-18 the `intent-os` mount was reading a branch 79 commits behind `main`, and branch switches surface as mass removed or changed sources. Each mount reads its own clone under `~/.local/share/ico/mounts/<mount name>`, which the nightly wrapper fast-forwards to `origin/main` before the scan. Nothing else may write to those clones.

Create a clone once per mount (a local clone reuses the existing objects; the origin is then pointed at GitHub):

```bash
M=~/.local/share/ico/mounts
git clone --no-checkout ~/000-projects/intent-os "$M/intent-os"
git -C "$M/intent-os" remote set-url origin https://github.com/intent-solutions-io/intent-os.git
git -C "$M/intent-os" fetch origin main
git -C "$M/intent-os" checkout -B main origin/main
git -C "$M/intent-os" branch --set-upstream-to=origin/main main
```

Then register it (new brain) or relocate an existing mount onto it (see § Relocating a mount). For the Bob's Big Brain team path the five mounts are:

```bash
ico --workspace ~/.teamkb/brain mount add bbb-umbrella  ~/.local/share/ico/mounts/bbb-umbrella
ico --workspace ~/.teamkb/brain mount add bbb-compiler  ~/.local/share/ico/mounts/bbb-compiler
ico --workspace ~/.teamkb/brain mount add bbb-registrar ~/.local/share/ico/mounts/bbb-registrar
ico --workspace ~/.teamkb/brain mount add bbb-plugin    ~/.local/share/ico/mounts/bbb-plugin
ico --workspace ~/.teamkb/brain mount add intent-os     ~/.local/share/ico/mounts/intent-os
```

Before each scan the wrapper visits every Git clone directly under `ICO_MOUNT_CHECKOUT_ROOT` (default `~/.local/share/ico/mounts`) and runs `git fetch origin main` (bounded by `ICO_MOUNT_FETCH_TIMEOUT`, default 120 seconds per clone) plus a fast-forward-only merge. It fails closed, alerting and skipping the compile, when a clone is not on `main`, has local changes, cannot fetch within the bound, or cannot fast-forward. Each clone's compiled head is written to the run log and to `mountHeads` in `~/.local/state/ico-maintain-daily/last.ok`, so a receipt can be traced to exact commits. Git checkout sets file mtimes to checkout time, so `scan.mounts[].newestInputMtime` on these mounts is the last fast-forward, not the last edit.

The scanner is recursive, skips hidden directories and `node_modules`, accepts supported extensions case-insensitively, and assigns a stable collision-resistant raw path from mount identity plus relative path. Git mounts enumerate tracked files plus non-ignored untracked files, so ignored caches and permission-restricted scratch backups are outside the knowledge surface instead of becoming silent scan gaps. A Git enumeration failure still fails the run. Content hashes, not mtimes, decide freshness. Direct repository mounts disable the input-age gate by default because an unchanged repository can be healthy. Set `ICO_MAX_INPUT_AGE_DAYS` only for a derived feed that has an explicit delivery SLA; the receipt still records each mount's newest observed mtime.

Removing a tracked source is fail-closed. Maintenance reports `removed_source_requires_retirement`; it does not erase compiled knowledge or pretend the deletion was governed.

## Retiring removed sources

When a mounted file that maintenance already tracks disappears, every run fails with `removed_source_requires_retirement` until an operator says why. The receipt lists the affected origins as `<mount id>:<relative path>` in `scan.removedOrigins`. Decide per origin whether the removal was intended: a file deleted or moved on the branch you mean to mount. If the mount is not a dedicated clone of `main` (§ Production mounts), relocate it instead of retiring.

Preview, then retire with a reason that names where the content went:

```bash
ico --workspace ~/.teamkb/brain maintain retire --all-removed --dry-run \
  --reason "Moved into 000-docs/legal (private, git-excluded) on 2026-09-28"
ico --workspace ~/.teamkb/brain maintain retire --origin intent-os:legal/README.md \
  --reason "Moved into 000-docs/legal (private, git-excluded) on 2026-09-28"
```

`--origin` takes `<mount name or id>:<relative path>` and is repeatable; `--all-removed` takes every origin the scan currently reports. Retirement refuses the whole request when any named origin is not currently reported as removed (a live file or a typo), when a mount is missing (every file in it would look removed), or when the reason is under 10 characters.

Retirement deletes nothing. `raw/` stays append-only and compiled pages stay on disk. Under the brain write lock it records `retiredAt`, `retiredReason` and `retiredRunId` in each source row's `metadata.maintenance`, marks that source's compilations stale so they no longer feed concept extraction, and writes a `source.retire` trace event, an audit-log line and a receipt at `.ico/maintenance/retirements/<run id>.json`. Retired origins then count under `scan.counts.retired` and stop blocking maintenance.

If a retired file comes back byte-identical, the next run revives it: the content hash proves the retired summary came from those exact bytes, so maintenance clears the retirement, marks the compilations current again, and writes a `source.revive` trace and audit line without a provider call. A file that comes back with different content is an ordinary change and is recompiled.

## Re-admitting excluded sources

A source whose summary fails validation gets the exclusion marker `excludedReason: compile_validation`. It counts under `governedExcluded` and is never selected again while its bytes stay the same. That is right for a genuinely thin source. It is wrong when the rejection came from a compiler defect, such as quoted frontmatter read as `SCHEMA_INVALID` (fixed in #279) or a truncated reasoning reply read as `EMPTY_OUTPUT` (fixed in #280). After a fix like that, re-admit the affected sources so maintenance compiles them again:

```bash
ico --workspace ~/.teamkb/brain maintain readmit --all-excluded --dry-run \
  --reason "Rejected by compiler defects fixed in #279 and #280"
ico --workspace ~/.teamkb/brain maintain readmit --all-excluded \
  --reason "Rejected by compiler defects fixed in #279 and #280"
```

`--origin <mount name or id>:<relative path>` (repeatable) selects specific sources. Re-admission refuses the whole request when a named origin is not currently excluded, or when the reason is under 10 characters. It skips retired origins.

Re-admission makes no provider call and writes no page. Under the brain write lock it removes `excludedReason` and records `readmittedAt`, `readmittedReason` and `readmittedRunId` in each source row's `metadata.maintenance`. It writes a `source.readmit` trace event, an audit-log line and a receipt at `.ico/maintenance/readmissions/<run id>.json`. Later scheduled runs select the sources as pending work, `--max-candidates` at a time, and validate each again. A source that still fails is excluded again, under that run's receipt.

## Relocating a mount

Moving a mount to a different directory must keep its id: origins are keyed `<mount id>:<relative path>`, so `mount remove` plus `mount add` would mint a new id and make every tracked source look removed. Use `maintain relocate`, which keeps the id and records the move:

```bash
ico --workspace ~/.teamkb/brain maintain relocate --mount intent-os \
  --path ~/.local/share/ico/mounts/intent-os \
  --reason "Read merged main from a dedicated clone, not the shared checkout" --dry-run
ico --workspace ~/.teamkb/brain maintain relocate --mount intent-os \
  --path ~/.local/share/ico/mounts/intent-os \
  --reason "Read merged main from a dedicated clone, not the shared checkout"
```

Under the brain write lock it scans all mounts, sets the new path, rescans inside the same transaction, and reports the before and after counts. Identical files stay `unchanged`, differing files become `changed`, and files only in the new directory become `new`; the next maintenance run compiles them. It refuses, changing nothing, when the reason is under 10 characters, the named mount or the new directory does not exist, the mount already reads from that directory, another mount reads from it, or the audit log or receipt directory is not writable. It also refuses when the new directory would make tracked sources look removed, listing the first one; pass `--allow-removed` only when that loss is intended, then retire them (§ Retiring removed sources). A committed move writes a `mount.relocate` trace event, an audit-log line and a receipt at `.ico/maintenance/relocations/<run id>.json`.

## Install and schedule

Install only from a committed tree:

```bash
scripts/operations/install-ico-cli.sh
scripts/operations/install-ico-maintenance.sh
systemctl --user list-timers ico-maintain.timer
```

The CLI installer builds an npm tarball, installs independent dependencies into `~/.local/opt/ico/releases/<git-sha>`, allows only the pinned `better-sqlite3` native install script, initializes and reads a disposable database as its cold-start preflight, and atomically flips `~/.local/opt/ico/current` and `~/.local/bin/ico`. It never overwrites a commit-addressed release.

The timer starts at 01:10 local time and caps the run at 75 minutes, before the 02:45 dev-box backup replication. The wrapper selects MiniMax-M3 through the normal provider registry and decrypts `.minimax.key` from `~/.config/intentsolutions/api-providers.sops.json` only in process memory. It writes liveness evidence under `~/.local/state/ico-maintain-daily/` and sends a high-severity `sys-automation` event through the governed alert floor only on failure.

## Operator checks

Run a read-only discovery before changing mounts or provider configuration:

```bash
ico --workspace ~/.teamkb/brain maintain --scan-only --max-input-age-days 0
jq '{status,errorCode,progress,inference,scan,rawPaths}' ~/.teamkb/brain/.ico/maintenance/latest.json
```

Inspect the scheduled unit and the latest receipt:

```bash
systemctl --user status ico-maintain.service --no-pager
journalctl --user -u ico-maintain.service -n 100 --no-pager
jq . ~/.teamkb/brain/.ico/maintenance/latest.json
```

The default inference ceiling is `$1.00` per UTC day. A projection above the ceiling is a retryable failure, not permission to spend more. Raise `ICO_DAILY_CEILING_USD` only with an explicit operator decision backed by the receipt's projected and measured operation costs.

## Rollback

Each installed release is self-contained. To roll back the CLI, atomically repoint both symlinks to a previously cold-started SHA release:

```bash
ln -s ~/.local/opt/ico/releases/<known-good-sha> ~/.local/opt/ico/.rollback-current
mv -Tf ~/.local/opt/ico/.rollback-current ~/.local/opt/ico/current
ln -s ~/.local/opt/ico/current/node_modules/.bin/ico ~/.local/bin/.rollback-ico
mv -Tf ~/.local/bin/.rollback-ico ~/.local/bin/ico
ico --version
```

Disable only the schedule with `systemctl --user disable --now ico-maintain.timer`. Receipts, source rows, and compiled pages remain intact.
