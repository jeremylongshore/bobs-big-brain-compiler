# Changelog

## [1.24.0](https://github.com/jeremylongshore/bobs-big-brain-compiler/compare/v1.23.1...v1.24.0) (2026-12-25)


### Features

* **capture:** retain operator-bound source origins across deduplication ([#274](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/274)) ([b49133c](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/b49133c896b5c445a8c26313300a9152496691ae))
* **compile:** make the nightly's email, review, heal and skill paths settings ([#292](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/292)) ([2c4ec3f](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/2c4ec3f2cc9d2618df28baf19de5833556c24e45))
* **compile:** record per-call model and prompt lineage in traces ([#255](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/255)) ([a4c4737](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/a4c4737e56c6f23d290b81e3ead7f0f96a139401))
* **compile:** send the nightly's alerts through TEAMKB_ALERT_CMD when it is set ([#293](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/293)) ([dc9487b](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/dc9487bf6626da1fd266b269a5550b1ca6d4e47e))
* **custody:** preserve complete compilation input lineage ([#269](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/269)) ([cbd3306](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/cbd3306d3678184e9083ac46476d05bbe3e9503d))
* **dev:** add check:changed so a push runs the tests the change touches ([#288](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/288)) ([2fa3183](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/2fa3183f73d4335efbac5f4add4464abf412b737))
* **distiller:** measure review attempts without leaking content ([#264](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/264)) ([33fd4af](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/33fd4aff4c27456cddb26c23ef4f27dbd93a4816))
* **distiller:** ship a bundled capture gate the nightly compile can use without intent-os ([#291](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/291)) ([6bd1f54](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/6bd1f542cfe30096c6318ffc296afa746da97868))
* **maintain:** add a receipted `ico maintain retire` for deliberately removed sources ([#239](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/239)) ([1c0328f](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/1c0328f1816733b7512140169e1ebe43bb048848))
* **maintain:** add a receipted readmit command for validation-excluded sources ([#281](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/281)) ([40bb9a8](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/40bb9a882e9ae6c50254d12874a7be3ffcf3209d))
* **maintain:** relocate mounts onto dedicated main clones without orphaning sources ([#242](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/242)) ([72665d6](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/72665d6aaf4c0dc81997a29cbfc9d3844e00bff4))
* **nightly:** name the processes the orphan cleanup reaps ([#282](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/282)) ([a66ab3f](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/a66ab3f92df146f6922b2e24b7f519ced9557a28))
* **pre-push:** run affectest from the pre-push hook in place of scripts/check-changed.sh ([#299](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/299)) ([d6d775d](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/d6d775db5679bf1a9d545204e7e024875e841b9b))


### Bug Fixes

* **api:** sanitize provider errors before retry decisions ([#250](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/250)) ([163a847](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/163a847b2bfdd498d067fd08f67e8eddfc161ffb))
* **compile:** disambiguate wiki outputs by logical identity ([#256](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/256)) ([9dc7488](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/9dc74889fefa506b7cce2995b24cff1c8150a246))
* **compiler:** accept YAML-quoted frontmatter scalars from the model instead of rejecting them ([#279](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/279)) ([281beb7](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/281beb7146e0976f080bb9101f3c0f9b3abcbcf7))
* **compile:** retire superseded summaries on incremental re-register; report faithfulness per page ([#286](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/286)) ([401dc6b](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/401dc6bbdb2bbc766f05ea3d2a37821d1a77f985))
* **compiler:** preserve explicitly configured batch token ceilings ([#254](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/254)) ([b7ad84b](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/b7ad84b8cdb1772434c52f7858ebc02e4da9116f))
* **compile:** stop the nightly when the brain MCP config names an unset variable ([#294](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/294)) ([d1655ac](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/d1655ac4a6be5be6b89ef4c8d96474979d2597ec))
* **compile:** stop when the chosen agent is missing instead of switching provider ([#296](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/296)) ([1947eb9](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/1947eb901090a5b8d74e40860649ff6e7df8bd91))
* **config:** keep workspace provider selection consistent through transport ([#253](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/253)) ([8c619a5](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/8c619a53f05feac258eca9a118d8f7e5c76c1920))
* **dev:** keep CLI tests off the caller's repository and run the pre-push check for a HEAD push ([#289](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/289)) ([659442f](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/659442f171095cae7e4a0a54521971b5174a7862))
* **distiller:** let the alert floor choose the channel for compile alerts ([#290](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/290)) ([25ab854](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/25ab8545ad2fde6d8cf429f37f7c229501ccabcc))
* **distiller:** record per-attempt phase diagnostics directly ([#268](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/268)) ([b900bc6](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/b900bc6bcdad5a41dbedc108bc7d033eaa9aa98a))
* **distiller:** require verified distinct nights for soak graduation ([#259](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/259)) ([c32bdab](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/c32bdab54a69e19288352b69c7394ffb35b1df09))
* **distiller:** run groundedness evaluator through release symlinks ([#267](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/267)) ([8130854](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/8130854121df43cc624d3d033994b2dbf1227272))
* **distiller:** stop writing liveness markers to the retired notify-lib directory ([#275](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/275)) ([bbcbbd4](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/bbcbbd4b5b81f9620673f94e04c707500011f003))
* **eval:** fail the weekly faithfulness eval when its judge cannot run ([#285](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/285)) ([a949c19](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/a949c19f084cb6d77173b9dc667f2a3214c99909))
* **eval:** report an unanswered faithfulness judge as not measured ([#302](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/302)) ([c6d14a0](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/c6d14a0848abde018ed1aca24d2fccb56d60398c))
* **evals:** judge 30 pages per faithfulness run and re-derive the floor from measured runs ([#287](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/287)) ([c29f27b](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/c29f27bc9e797b39f16ed408e3103b48092c9292))
* **ingest:** bind library snapshots and remove HTML regex backtracking ([#271](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/271)) ([c3aabbe](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/c3aabbeaec6c71338f0b4af3b4d016cb702580f9))
* **ingest:** defer PDF startup and preserve Result failures ([#246](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/246)) ([e69d86e](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/e69d86e0c071c7f05b9c43489d7f22d353096689))
* **ingest:** persist the exact scanned source snapshot ([#270](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/270)) ([0efaee1](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/0efaee108771e8da56fc284b58a730caa2d09891))
* **ingest:** screen decoded CLI sources before persistence ([#273](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/273)) ([018a912](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/018a912269115d0d70787759e5782a5a9c38a978))
* **ingest:** screen library content before persistence ([#272](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/272)) ([64e5869](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/64e5869c60800bcd642ae93872c348a3abf4b482))
* **kernel:** run write-lock critical sections only after flock holds the lock ([#244](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/244)) ([5d45bac](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/5d45bac1fe93a9a9f3bad375f189da6067e1be12))
* **maintain:** retry a one-off provider timeout next run instead of failing the whole night ([#284](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/284)) ([91e64aa](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/91e64aaf2733c1e8f352676649925750296016f7))
* **maintenance:** give MiniMax-M3 output headroom and report cut-off replies as OUTPUT_TRUNCATED ([#280](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/280)) ([10247ed](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/10247edcc48dca61ad257e7477782b4f5cf4812a))
* **nightly:** default the C8 gate to the deployed copy and keep the run deadline above the agent timeout ([#277](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/277)) ([77e5ab1](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/77e5ab178ca13babc1f53c6f9624dac0a47dc168))
* **nightly:** give the review agent only Read and Bash built-ins so it cannot hang on background work ([#298](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/298)) ([c9a4d7e](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/c9a4d7ed8383730d2499da73fae8930bd5949e82))
* **nightly:** run the review agent under a tool allow-list, not blanket approval ([#297](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/297)) ([b8e52e0](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/b8e52e01aeb57dadd0f13a68a936cf80d6394d79))
* **security:** migrate shared schemas to patched Zod and Vite ([#247](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/247)) ([fa19692](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/fa19692f880d7493d43821c1ec669317317e0301))
* **security:** patch scoped esbuild toolchain consumers ([#252](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/252)) ([56c6f33](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/56c6f3367007e4a60558fd0fa934d8a0d92668fd))
* **security:** upgrade Anthropic SDK with consumer contracts ([#251](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/251)) ([d8fbebe](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/d8fbebe8d92bd8e2d30a1a3aa080f69ba8dca859))
* **spool:** give every batch its own filename so none is overwritten ([#301](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/301)) ([a00627d](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/a00627dbef635e3346898cb2299931fa20ff0ae0))
* **spool:** make the hand-off preview, promotion and audit match the real emit ([#300](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/300)) ([e418c9f](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/e418c9fcc951e63c80a7da17bbdff02aa283d912))
* **test:** enforce package coverage floors on source files ([#258](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/258)) ([0052f9c](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/0052f9c442a0ee8e6074f715d0c31a56e123b81f))
* **tooling:** patch audited development dependency paths ([#249](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/249)) ([9fd6e36](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/9fd6e36ba5b472e728edac846c82e4fb40ba2df2))

## [Unreleased]

### Security

- Override `es-toolkit` to `^1.53.1` (resolves 1.54.0). The 1.46.1 copy pulled in by `@commitlint/cli` is affected by GHSA-mc5p-3gj7-h877 (CVSS 8.1), which failed the Security Audit gate. Dev-only: it reaches the repo only through the commit-message linter.

### Changed

- The pre-push check is now [affectest](https://github.com/jeremylongshore/affectest) (v0.1.2+ on
  `PATH`) reading `.affectest.json`; `scripts/check-changed.sh` and its rule test are removed.
  Same selection, checked path by path against the old script: workspace packages run with their
  dependents and then the integration lane, the internals skill scripts run their test runner, a
  top-level script runs the `test-<name>.sh` beside it, and a script in `scripts/distiller`,
  `scripts/eval` or `scripts/operations` runs every test in that directory through the new
  `scripts/run-dir-tests.sh` (which fails when a directory has no tests). Anything else, or any
  doubt, runs the full suite. `pnpm check:changed` still works. The profile and directory runner
  are pinned in `.harness-hash`.

### Fixed

- The weekly faithfulness eval no longer reports a rate-limited judge as a quality regression.
  When the judge scores under 80% of the sample it waits and retries (3 attempts, 20 minutes apart
  by default), then exits 2 with `NOT MEASURED` and the judge's error. A high score on a handful
  of pages no longer passes either.
- Two spool emits in the same second no longer overwrite each other. Batch names gain a random
  suffix (`spool-<timestamp>-<8 hex>.jsonl`). Before, a second emit, from the same workspace or
  another sharing `~/.teamkb/spool`, replaced a batch the first run had already recorded as sent.
- The hand-off to the Registrar now does what it reports:
  - `ico promote` stamps the page `type` that `ico spool emit` needs. Promoted pages were always
    skipped with `MISSING_TYPE`; pages promoted by earlier versions are now typed by their wiki
    directory.
  - `ico spool emit --dry-run` leaves out, and lists, pages a live run would quarantine for having
    no receipt. It used to promise candidates the live run never emitted. It still moves nothing.
  - A page is no longer flagged a suspected duplicate of one that can never be emitted.
  - `ico audit verify` also checks batches written outside the workspace, including the default
    `~/.teamkb/spool`, using the output directory in the chained trace. Batches already ingested
    are counted (`spoolBatchesMovedOn`), not reported as breaks.
  - The quickstart's `ico ingest` step passes `--yes`, so it works in scripts and CI.
- The nightly inbox review no longer times out waiting on background work. The tool
  allow-list approved tools but removed none, so under `dontAsk` the review agent could
  start a background subagent and a scheduled wakeup; `claude -p` then waited until the
  900 s timeout killed it (2026-12-19 and 2026-12-22). The review now runs with
  `--tools Read,Bash`, so those tools do not exist in its session; the brain tools still
  come from the MCP config.

### Changed

- Align the npm development dependency and vendored audit-harness with published
  2.0.0. Retain the Compiler's policy inventory and thresholds; record the exact
  upstream payloads in the local source supplement. Currency text and fail-closed
  scanner behavior follow the bundled migration guide. No live brain deployment
  or adoption of unpublished harness 3.0.0 is included.

### Added

- Add sanitized review-phase runtime observations with monotonic elapsed time,
  provider selection, agent-reported counts and available terminal client usage.
  Missing usage stays unavailable; fake-agent tests cover skips, failures and
  timeouts. Installer integration remains separate; no live cron was activated
  (`compile-then-govern-6ps.14`).

### Fixed

- **The nightly review agent runs with an enforced tool allow-list.** The wrapper
  launched `/teamkb-review` with `--dangerously-skip-permissions`, so the agent could run
  any shell command as the operator. It used that to resolve holds through the local
  curator CLI, which the API refuses it, leaving receipts that call it a human. The
  review now runs with `--permission-mode dontAsk --allowedTools` naming only phase-marker
  echoes, Read and the team-mode brain tools (`brain_holds` and `brain_hold_recommend`
  included); anything else is refused, not prompted for.

- Count only distinct prior digest nights with valid outcomes and matching read-proof
  receipts before automatic compile graduation. Failed or unverified outcomes do
  not count, duplicate rows count at most once, and changed valid outcomes invalidate
  earlier read proofs. Explicit mode overrides and dry-run persistence are retained.

- Disambiguate new wiki outputs using typed source/page identity suffixes and
  preserve `+`/`#` in derived-title comparison. Refuse conflicting file, path or
  cross-kind database ownership before staging; retain summary cache IDs on reruns.
  Resolve unique title links to suffixed pages and report duplicate output paths
  separately from ambiguous legacy rows in lint. Existing pages and history are
  not migrated or retired (`intentional-cognition-os-l13.12`, decision 047).

## [1.23.1](https://github.com/jeremylongshore/bobs-big-brain-compiler/compare/v1.23.0...v1.23.1) (2026-10-04)


### Bug Fixes

* **ci:** make the OSV dependency scan fail on HIGH+ and remediate what it was hiding ([#234](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/234)) ([ee3c6b0](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/ee3c6b00537688f607748328c556d2e7a38a2194))
* **spool:** clean up and tolerate crashed spool writes, with per-step crash tests ([#230](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/230)) ([f68b0d6](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/f68b0d6a0224df3d0e6e695d6f77ba94864198ae))

## [1.23.0](https://github.com/jeremylongshore/bobs-big-brain-compiler/compare/v1.22.0...v1.23.0) (2026-09-25)


### Features

* **compile:** gate model output, attribute sources, and extend audit verification (l13.1/.5/.7/.8) ([#181](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/181)) ([7927204](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/79272047ffaa7fb22483060b9080a8d0a0f5cf2a))
* **compile:** gate successful runs on retrieval self-heal ([#187](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/187)) ([3179ac8](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/3179ac819135cf012525020f568f2237bc584ebd))
* **maintain:** add explicit receipted unmetered mode ([#207](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/207)) ([8b8adce](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/8b8adce486bc1452e86d6240f4abdf9a5e03df30))
* MiniMax-M3 distiller with groundedness eval + scheduled faithfulness floor (l13.9/l13.10) ([#180](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/180)) ([fb96c06](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/fb96c0669a1e12bf54b4051627637e23bf2d5c44))
* receipts-precede-visibility floor (G1) + cross-day trace chaining (G3) ([#176](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/176)) ([a4b7922](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/a4b79225fa849a5880ce77b537a33cff65c8f683))
* **spool:** add deterministic quality gate ([#193](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/193)) ([543877b](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/543877b9588d3f837ac05659cf0bcdd049725b38))
* **spool:** bound incremental emission ([#190](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/190)) ([ab61f2f](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/ab61f2fd86fb0ddd9c295c3099ee112834d4e062))
* **spool:** emit verified batch receipts in manifests ([#192](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/192)) ([86917c6](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/86917c6d8dd53481ab04006ae358ebee002b2801))


### Bug Fixes

* **ci:** make the golden-corpus workflow valid and move it off node20 actions ([#221](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/221)) ([1b57728](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/1b57728fcea141f046642b6c7e193cc8c20b6546))
* **ci:** repair plugin script Ruff baseline ([d93816b](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/d93816b81c01af69518646b368e1c2913cd41d2a))
* **ci:** repair plugin script Ruff baseline ([666daac](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/666daac6600f3d95604f7e0dfbe6c29142be91aa))
* **cli:** serialize live writes with brain lock ([#203](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/203)) ([1831517](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/1831517f100f36b6fa5a2236bec44bc29004c292))
* **distiller:** bound each complete nightly run and terminate descendants ([#214](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/214)) ([1a6a5f4](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/1a6a5f474c64b3c6edc3790e9da261030bc0ad6a))
* **distiller:** verify governed outcomes and recover missed nights ([#213](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/213)) ([723d243](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/723d243cd1478b03876675dc3158f1ce5b0d570b))
* **docs-ci:** stop Docs Quality from failing on release-please's generated changelog ([#222](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/222)) ([84777b8](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/84777b8a189e65d3e924bfcaa648ab0d55a7ceff))
* **evidence:** unpin the kernel from 0.1.x and make bundle validation fail closed ([#182](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/182)) ([f968bf3](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/f968bf34258e43b8688739eb995ecd49b105a15f))
* **hooks:** chain beads through Husky ([#185](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/185)) ([35c821f](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/35c821fc7fa81a8ea53aeb730f15d1c684ab22c9))
* **ingest:** persist stale dependencies and mount freshness ([#201](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/201)) ([26764a5](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/26764a5c0ad9b6002944120a8d259c242d84c438))
* **maintain:** bind resume checkpoints to source hash ([#209](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/209)) ([cdcd905](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/cdcd9055fd55a40bfa5b01b7125ba55e7f0deafa))
* **maintain:** compile only current source versions ([#210](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/210)) ([feb34d0](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/feb34d01f80108c6097f47a1766bcc4b060eb353))
* **maintain:** recompile changed mounted sources ([#208](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/208)) ([c0e6fa5](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/c0e6fa5aadec53da68149e3b0cbda848dff8068f))
* **ops:** make ICO maintenance receipted ([#206](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/206)) ([3cb2f88](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/3cb2f88ebf7e3c4ae6e03ebc173437db9210dd41))
* **ops:** route nightly compile through governed Buzz ([#205](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/205)) ([cb88096](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/cb8809654d8f904bdf7849e92daa66aaef8881d4))
* **plugin:** harden ico-your-internals for skills.sh ([#212](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/212)) ([e79cf18](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/e79cf181033d3d4c91da8e463260cfcabafb0cc7))
* **provider:** make the MiniMax-M3 compile path actually usable — strip inline &lt;think&gt; and price it ([#183](https://github.com/jeremylongshore/bobs-big-brain-compiler/issues/183)) ([cddb2fe](https://github.com/jeremylongshore/bobs-big-brain-compiler/commit/cddb2fe0e16c9e793483b5635c85e7f284f9f748))

## [Unreleased]

### Added

- Record client-reported model IDs and versioned exact-prompt hashes in model-backed
  compile traces, retaining retry attempts and all merged map/reduce contributors
  without storing prompt text (`intentional-cognition-os-l13.13`).

### Fixed

- Preserve explicitly configured batch response-token ceilings above 8,000 while retaining the automatic scaling cap and per-call override priority.

- Pass resolved workspace provider settings into `loadConfig`-based CLI clients so `.env`-only
  provider, wire, base URL, key and model values reach the selected transport.
  Environment variables retain precedence without exporting file settings into
  the process environment (`intentional-cognition-os-6g8`).

- Upgrade all resolved Zod dependencies to 4.6.7 and Vite to 7.3.7 to address
  GHSA-mrhx-c7xc-m3w5 and GHSA-587h-7wmj-h5pm. Early collection rejection
  applies to schemas with size bounds; library-behavior regression tests cover
  arrays, sets, and maps. No production collection limits are added.

- Each nightly compile date now has a 3,000-second outer deadline and a 10-second
  termination grace, covering compile, review, audit, and notification work. Expired runs
  terminate their process group and tracked descendants, retain the pending date, and
  return failure. Linux child supervision also adopts and reaps earlier orphaned PTY
  descendants after a normal wrapper exit. SMTP/ntfy calls and inbox-review termination
  also have explicit bounds.

- Nightly compilation uses the configured encrypted MiniMax credential without inheriting
  expired Claude OAuth, refuses implicit provider changes, and checks a valid per-date
  outcome plus the live audit before success. Its C8 MCP boundary filters actual capture
  candidates through the existing disclosure policy; failed or denied captures never reach
  the native spool. A bounded dispatcher persists missed dates across restarts. Companion
  [umbrella PR 95](https://github.com/intent-solutions-io/bobs-big-brain-umbrella/pull/95)
  owns the commit-addressed installer; runtime deployment remains a separate verification step.

### Changed

- Migrate `@ico/types` to Zod 4, including explicit string keys for trace payload
  records. UUID validation now enforces RFC version/variant bits, and missing-field
  diagnostics use Zod 4 wording. Internal consumers sharing Zod schemas must use
  compatible Zod 4 types. The vendored contract now rejects offset timestamps;
  production UTC wire emission and the spool UUID namespace are unchanged.
  An offline test exercises shared-schema parsing
  and schema generation through the actual Anthropic SDK structured-output helper.

- Hardened the public `ico-your-internals` plugin skill to v0.3.0: dry runs are
  now write-free and credential-free, estimates above $0.50 fail closed without
  the `--approve-budget` operator flag, citation resolution cannot escape the declared
  target/workspace roots, and rendered public artifacts allowlist and redact
  private diagnostics. The Claude plugin manifest now follows the current spec.
- The GitHub repository was renamed from `intentional-cognition-os` to `bobs-big-brain-compiler` on 2026-07-19 (public product name: **Bob's Big Brain Compiler**). GitHub 301-redirects the old URLs. The npm package name `intentional-cognition-os`, the `@ico/*` scope, and the bead prefixes are unchanged.
- Scheduled ICO maintenance is now a separate receipted path from the team distiller. `ico maintain` scans registered mounts case-insensitively, classifies disclosure-blocked files explicitly, and compiles deterministic bounded source-scoped batches under the required writer lock and spend ceiling. `partial` receipts expose processed and remaining counts without claiming freshness, and every receipt names its `mounted-source` scope so the final batch cannot silently expand into an all-corpus rewrite. Provider usage is recorded once per actual API call, so a multi-page response cannot multiply the spend total through duplicated page rows. Incremental affected-set planning now selects only the newest compilation row for each `(type, output_path)`, avoiding obsolete historical rows being recompiled or charged as current work. Commit-addressed CLI installation and user-systemd scheduling are included.
- Added a manual MiniMax-M3 golden-corpus workflow that runs all six compiler passes, scores real source/concept/topic output, and uploads a secret-free machine-readable receipt. Refreshed the test audit and provider documentation to keep deterministic test evidence separate from live model-output quality evidence (l13.18).
- l13.15 routes the nightly compile wrapper through the shared Intent OS alert-floor/Buzz seam, with deterministic human-readable fallbacks, canonical `sys-*` topics, and no direct ntfy/Slack/`notify-lib` transport. Ownership is documented in `000-docs/045-AT-ARCH-nightly-compile-notification-routing.md`; semantic hardening is tracked by Intent OS `spine-8fl.2` / #329, while estate-wide caller migration and compatibility deletion are tracked by `spine-8fl.3` / #331.
- Re-ingest now durably marks direct and cross-source dependent compilations stale, and mount-backed ingest records `sources.mount_id` plus `mounts.last_indexed_at` after successful registration (l13.17 / #200).

### Fixed

- `ico ingest`, `ico promote --yes`, and `ico unpromote --yes` now serialize their durable database/filesystem mutations with the canonical brain writer lock, report contention as retryable, and surface degraded mode when `flock` is unavailable. Dry-run and confirmation-refusal paths remain non-mutating and lock-free. (#202)

## [v1.22.0] - 2026-07-18

### Changed

- **Releases are now PR-gated.** The auto-release workflow used to push a `chore(release)` commit directly to `main`, which the branch-protection required-check gate (CodeQL) now correctly declines — leaving orphan tags. The `push: [main]` auto-trigger is removed; releases go through a version-bump PR (which passes CodeQL like any change) + a tag, matching the rest of the stack. The `workflow_dispatch` path is retained. (see `.github/workflows/release.yml`)

### Added

- `ico spool emit --bulk` stamps every emitted candidate `source: bulk_import` + `trustLevel: untrusted`, so a whole-machine digestion is distinguishable from a curated import and INTKB's `source_trust` policy can flag it for review (default emit stays `import`/`medium`). (#168)
- Advisory-only MiniMax-M3 PR reviewer with two independent lanes (defect + claims); non-blocking, fork-safe (runs on `pull_request`, never hands the API key to forked code), gated behind `ENABLE_MINIMAX_REVIEW`. (#166)
- On any merge that touches `CHANGELOG.md`, dispatch a `changelog-updated` event to the umbrella so its aggregated changelog mirror refreshes immediately instead of waiting for the weekly cron. (#155)

### Fixed

- README corrected for the current compile engine: the model backend is a pluggable provider registry (Claude by default, or any OpenAI-/Anthropic-wire provider / local server via `ICO_PROVIDER`), not Claude-only; and the ecosystem link repointed to the renamed umbrella repo `intent-solutions-io/bobs-big-brain-umbrella`. (#167)

## [v1.21.0] - 2026-07-01

- feat(compile): governed freshness via incremental compile + DeepSeek cost gate (e06.5 / R12) (#154) (af3a7eb)

## [v1.20.0] - 2026-07-01

- feat(evals): sampled compile-faithfulness (groundedness) eval (#153) (f428ab5)

## [v1.19.1] - 2026-06-25

- fix(compiler,kernel): address review feedback on #149/#150 (#151) (decc7f1)

## [v1.19.0] - 2026-06-24

- feat(compiler): model-agnostic provider registry (anthropic/openai/local) (#149) (22914b0)

## [v1.18.0] - 2026-06-24

- feat(compiler): cross-batch contradiction detection via reduce pass (v2) (#150) (25498cf)

## [v1.17.3] - 2026-06-24

- fix(cli): read spool.tenantId from .ico/config.json (was a dead path) (#148) (ed2ef9d)

## [v1.17.2] - 2026-06-24

- fix(compiler): auto-scale the per-batch token ceiling + warn on truncation (#147) (f0d997f)

## [v1.17.1] - 2026-06-24

- fix(compiler): default DeepSeek to deepseek-chat + read reasoning_content (#146) (03786a3)

## [v1.17.0] - 2026-06-23

- feat(compiler): batch the cross-source compile passes (scale to large corpora) (#145) (c4062d4)

## [v1.16.1] - 2026-06-22

- EPIC 0 — ICO->INTKB spool write side (#142) (1aa9f74)
- chore(beads): close cze.1 — ingest disclosure guard merged (#144) (3d5ff4f)

## [v1.16.0] - 2026-06-21

- feat(ingest): reject comp/PII at the source with an ico ingest disclosure guard (cze.1) (#144) (051fc1c)

## [v1.15.0] - 2026-06-21

- feat(kernel): extract canonical content-derived UUID v5 derivation (EPIC 1) (#143) (a55a9d9)
- docs(readme): fix stale MIT license, version 1.0.5→1.14.0, 14→16 commands (#141) (e755fa2)
- chore(beads): link epic cze ↔ GH #140 ↔ Plane ICOS-24 (three-layer mirror) (2c5679b)
- chore(beads): track ICO ingest-time disclosure enforcement (epic cze) (6da4526)
- test(cli): command coverage for init/status/unpromote + index handlers (#139) (4ed5f62)
- docs: settle DECR 035 license to Apache-2.0 + canonicalize umbrella name (#138) (56f200c)

## [v1.14.0] - 2026-06-17

- feat(compiler): DeepSeek (OpenAI-compatible) LLM provider via ICO_PROVIDER (#137) (3226000)
- docs: fix ICO version drift in CLAUDE.md (1.6.1 → 1.12.0) (#136) (c55c297)
- docs(evals): cc-workflow-tools evaluation (gstack/superpowers/last30days) (f748949)
- chore(deps): bump @intentsolutions/audit-harness ^0.1.0 → ^1.1.5 (#134) (c9afc7b)

## [v1.13.0] - 2026-06-03

- feat(evals): add first-class functional-quality eval type (#133) (1192ad7)
- chore(beads): close 0wy.7 — CLI coverage past 80% (#132) (df666e9)
- test(cli): climb CLI coverage past 80% via command-driven tests (0wy.7) (#132) (9d6b685)
- chore(beads): close 0wy.8 — property tests merged (#131) (556843a)
- test(kernel): property-based tests for the deterministic core (0wy.8) (#131) (de802aa)

## [v1.12.0] - 2026-06-03

- feat(eval): emit canonical Evidence Bundle from ico eval run (--emit-bundle) (#130) (b03d011)
- chore: relicense MIT -> Apache-2.0 (match the IEP ecosystem) (#129) (bf33d6a)

## [v1.11.0] - 2026-06-03

- feat(deps): add @intentsolutions/core as a dependency (Evidence Bundle prerequisite) (#128) (7ee7b81)
- docs: add README banner (compile-layer, house style) (#127) (cb72417)
- docs: cross-link the Compile-Then-Govern ecosystem umbrella (#126) (de2605e)
- chore(beads): close 8rl — nightly smoke inherits INTKB's pinned qmd (#125) (7c7aed4)
- ci(nightly-smoke): inherit INTKB's pinned qmd, drop bun-global (intentional-cognition-os-8rl) (#125) (3a5a59f)

## [v1.10.0] - 2026-05-31

- chore(beads): close lz2 — key-free nightly smoke merged (#124) (20902f8)
- feat(ci): key-free nightly smoke of the deterministic cross-repo chain (lz2) (#124) (c81483a)
- docs(dogfood): record first full-green demo-e2e run (real key) (#123) (96a3d92)

## [v1.9.0] - 2026-05-31

- feat(demo): wire stages 5-6 (export → qmd index → search citation) in demo-e2e.sh (#122) (87c9231)

## [v1.8.1] - 2026-05-30

- fix(cli/compile): fail loudly on auth errors + all-source failures (u0j) (#121) (bb15953)
- chore(beads): file u0j — ico compile silent-fail on bad ANTHROPIC_API_KEY (23db8bd)
- chore(demo): wire scripts/demo-e2e.sh stage 4 to INTKB curator-cli (#120) (9b0bb58)

## [v1.8.0] - 2026-05-29

- feat(cli/audit): add --json mode + CLI handler tests + wire into demo (bvf) (#119) (7c551d5)

## [v1.7.0] - 2026-05-29

- feat(demo): add scripts/demo-e2e.sh — cross-repo proof-of-work orchestrator (1at) (#118) (aaca71b)
- ci(codecov): add Test Analytics + Components baseline customization (#117) (a1b79b8)
- ci(codecov): wire up Codecov coverage upload + project + patch gates (#116) (062e295)
- test(cli/spool): add handler tests for ico spool emit (zp6) (#115) (6d4ebc5)
- chore(beads,docs): file Q1 cross-repo proof-of-work demo epic + CLAUDE.md pointer (832ca87)
- docs(claude-md): refresh project state to v1.6.1 + bd race warning (b2c3403)
- chore(beads): re-close lhm (rapid-write race clobbered prior close) (d380fdc)

## [v1.6.1] - 2026-05-27

- Merge pull request #113 from jeremylongshore/docs/readme-tagline-version-align (78082c5)
- docs(readme): add v1.6.0 version suffix + align tagline with gist (8470685)
- chore(beads): final state — nwh closed, three epics closed, 11 deferred (e7e8c62)
- Merge pull request #112 from jeremylongshore/feat/plugin-scripts-lint-nwh (246b801)
- chore(beads): defer 11 P3 beads to 2026-07-01 + close 3 epics (39ee882)
- ci(plugin-lint): add shellcheck + ruff CI job for plugin scripts (nwh) (7ecebc7)
- Merge pull request #111 from jeremylongshore/feat/docs-sweep-dsn-55q.3 (1965501)
- docs(037): tighten GFM table-cell + YAML escape rationale (closes dsn) (19577e1)

## [v1.6.0] - 2026-05-27

- Merge pull request #110 from jeremylongshore/feat/test-hygiene-quickwins-0wy.2-wie (b910839)
- feat(test-hygiene): rename stryker config to ESM + extract scenario helper (491292d)
- chore(beads): close 7xp — paraphrase_robustness metric verified end-to-end (9e7af64)

## [v1.5.2] - 2026-05-26

- Merge pull request #109 from jeremylongshore/feat/audit-chain-race-fix-lhm (312c2e0)
- fix(kernel/audit): use FD-based open+fstat+write (CodeQL canonical safe pattern) (d32460a)
- fix(kernel/audit): drop existsSync check-then-use pattern in writeTrace (ad08dac)
- fix(kernel/audit): serialize writeTrace under SQLite EXCLUSIVE lock (lhm) (d09d62c)

## [v1.5.1] - 2026-05-26

- chore(beads): file P4 sweep bead for doc 037 prose polish (GFM table-cell escape semantics) (d870d64)
- Merge pull request #108 from jeremylongshore/fix/codeql-triage-corrections (2974682)
- fix(docs/security): correct CodeQL triage — hash-chain race is real, alert #13 reopened (fb11fb1)
- chore(beads): close 0wy.3 (CodeQL triage), file lhm (reliability follow-up) (d98b0d6)
- Merge pull request #107 from jeremylongshore/feat/codeql-triage-0wy.3 (96f69e0)
- docs(security): CodeQL alert triage — 31 dismissed, 1 follow-up bead (1613593)
- chore(beads): nhj.1 + 0wy.1 closed, 2v4 filed (compiler mutation deferral) (8e14ed8)

## [v1.5.0] - 2026-05-26

- Merge pull request #106 from jeremylongshore/feat/stryker-baseline-lock-0wy.1 (01490d8)
- feat(mutation): lock Stryker kernel baseline at 55% floor + wire to PR gate (e083c51)
- chore(beads): nhj.1 — upstream comment posted on gastownhall/beads#4135 (b03a2f0)
- chore(beads): close nhj.1 — dossier + candidate staged for upstream beads (4f6f6f0)
- Merge pull request #105 from jeremylongshore/chore/steveyegge-to-gastownhall-and-nhj.1-dossier (eda7f63)
- chore(beads): update upstream repo references steveyegge → gastownhall (b590258)
- chore(beads): sync state — close 55q.4 + cross-layer mirror evidence (916b005)

## [v1.4.4] - 2026-05-25

- Merge pull request #104 from jeremylongshore/feat/bd-sync-race-gemini-followups (43699e6)
- fix(bd-sync-repro): address PR #103 Gemini review findings (0e60ba5)

## [v1.4.3] - 2026-05-25

- Merge pull request #103 from jeremylongshore/feat/bd-sync-rapid-write-race-55q.4 (bf57454)
- fix(bd-sync): flush JSONL after every bead-side write (55q.4) (dbb3f87)
- Merge pull request #102 from jeremylongshore/feat/release-filter-nul-records (880ccbe)
- ci(release): fix commit-type filter — NUL records + line-anchored regex (19e0d22)

## [v1.4.2] - 2026-05-25

- Merge pull request #101 from jeremylongshore/feat/release-skip-chore-only (f242602)
- ci(release): emit single trailing newline + clean existing CHANGELOG (6d868d8)
- ci(release): skip release when commits since last tag are chore-only (0934483)

## [v1.4.1] - 2026-05-25

- chore(beads): close zcc epic — all 5 children done (af57b3c)

## [v1.4.0] - 2026-05-25

- Merge pull request #100 from jeremylongshore/feat/zcc-followup-experiment-and-md036 (20ece87)
- fix(docs): land the 2 round-2 fixes that missed first commit (d2c0fde)
- fix(experiments): round-2 Gemini findings — fail-fast + compile warn + stale comments (ab9b192)
- fix(experiments): address Gemini review findings on run.py (PR #100) (4f71191)
- chore(docs): tighten markdownlint — enable MD036, fix 8 violations (zcc.2) (70d97f4)
- feat(experiments): compile-then-govern vs RAG v1 results (zcc.4) (426ed73)

## [v1.3.0] - 2026-05-25

- Merge pull request #83 from jeremylongshore/feat/dogfood-v0.2-paraphrases (de66f09)
- ci(docs): round 5 — Vale.Repetition off (false positives on APA citations) (4d77dc8)
- ci(docs): round 4 — disable Vale.Spelling, accept 403 in lychee (ec0df89)
- ci(docs): round 3 — Vale.Terms off + lychee include is regex, not glob (63b5613)
- chore(beads): close zcc.3 — quickstart now branches on ANTHROPIC_API_KEY (baeba5d)
- refactor(kernel,ci): shared sha256Hex helper + drop fragile markdownlint action (zcc.5) (83ac967)
- ci(audit): wire ico audit verify into CI as a post-test gate (zcc.1) (728b78e)
- ci(docs): fix Vale + lychee — round 2 of doc-quality gate hardening (66dcb95)
- fix(audit): address code-reviewer findings from PR #83 (9e3629b)
- ci(docs): fix CI gate failures from initial doc-quality install (abd9b57)
- chore(beads): file follow-ups for out-of-scope items deferred from the spool epic (20af8dd)
- feat(audit): ico audit verify SHA-256 chain verifier (ziz.4) (e22f691)
- feat(spool): ICO → INTKB writer-side spool boundary (ziz.3 v1) (3776ba8)
- ci(docs): install 4-tool doc-quality gate (20ab200)
- docs(council): Phase 5+6 — post-thesis exec council Decision Record + 3 ICO build beads (b89c29c)
- docs(thesis): Phase 3+4 — land peer-reviewed ecosystem thesis paper as 034-AT-NTRP (c61fa36)
- docs(thesis): Phase 1+2 — research handoff bundle + cross-repo bead/Plane skeleton (91ab6dd)
- chore(beads): file bd update rapid-write bug + upstream-contrib epic (71b3868)
- chore(beads): repair bd-sync cross-refs lost to rapid-write race (18135aa)
- docs(beads): plain-English bead naming convention + hygiene reset (f0324d1)
- chore(beads): sync v0.2 bead state (er2/ytq/7xp/p6w closed, nwh/x5r filed) (bc99add)
- feat(dogfood): v0.2 render-summary, docs, and production v2 bank (040a6b3)
- feat(plugin/scripts): ask-loop.py extraction + --paraphrases flag (7742467)
- feat(plugin/scripts): paraphrase_robustness metric in verify.py (3439e07)
- feat(plugin/scripts): bank.py schema library + ADRs 029-032 (c9a9b92)

## [v1.2.5] - 2026-05-23

- fix(plugin/verify): resolve wiki/ citations against workspace cache (closes h99) (#82) (2ecefc5)

## [v1.2.4] - 2026-05-22

- fix(compiler): analyzeQuestion strict-then-broad + possessive normalization (closes fmo) (#81) (50a0053)

## [v1.2.3] - 2026-05-22

- fix(cli,plugin): ask --json + run.sh orchestrator + first real dog-food run (P1 bug filed) (#80) (0fb8b00)

## [v1.2.2] - 2026-05-21

- docs(dogfood): author intent-eval-core-v1 question bank + session-1 journal (#79) (1a0cb0d)

## [v1.2.1] - 2026-05-21

- fix(release): poll for npm propagation up to 120s, not fixed sleep 5 (#78) (25596ca)

## [v1.2.0] - 2026-05-21

- feat(dogfood,plugin): scaffold dog-food trail + /ico-your-internals skill (#77) (1b32149)

## [v1.1.2] - 2026-05-20

- chore(blame): ignore prettier-formatting sweep commit in git blame (ba9e012)

## [v1.1.1] - 2026-05-20

- fix(release): build before tests, sync all workspace versions, publish to npm (OC5) (#76) (e1b7bed)

## [v1.1.0] - 2026-05-20

- docs(readme): rewrite for new readers — concrete intro + alternatives table (670405a)
- feat(test-infra): install Intent Solutions Testing SOP layers L0-L7 (e0efdee)
- chore(style): apply prettier formatting to existing files (26de1d7)

## [v1.0.7] - 2026-05-20

- docs(gate): reconcile lint perf metrics with E10-B06 bead (PR #73 follow-up) (#75) (c181452)

## [v1.0.6] - 2026-05-20

- chore(beads): file oc5 — auto-release workspace-lockstep fix (9635f52)

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

Versions ≥ 1.0.0 follow strict Keep a Changelog sections (Added / Changed /
Deprecated / Removed / Fixed / Security). Pre-1.0 entries below v1.0.0 retain the
auto-generated one-line conventional-commit format from the project's
release-please workflow; they are preserved verbatim as historical record and
not reformatted retroactively.

## [Unreleased]

## [v1.0.5] - 2026-05-19

Documentation-shape release: brings CHANGELOG.md into strict Keep a
Changelog conformance, ships it inside the npm tarball, and back-fills
the auto-release patches that landed as single-line entries.

### Added

- `CHANGELOG.md` now ships in the npm tarball. `packages/cli/package.json`
  `files:` list declares it; `tsup` `onSuccess` copies it from the repo
  root into the CLI package directory alongside README + LICENSE (same
  gitignored-copy pattern).
- Keep a Changelog preamble + `[Unreleased]` section per the spec.

### Changed

- Reformatted v1.0.1, v1.0.2, v1.0.3, v1.0.4 entries into Keep a Changelog
  sectioned form (back-fill of what the auto-release / earlier manual
  cuts emitted).
- Public GitHub gist updated to embed the full CHANGELOG verbatim
  (instead of the prior summary list of "prior milestones").

### Fixed

- npm-side discoverability of changelog: users `npm install`-ing the
  package now get `CHANGELOG.md` next to `README.md` and `LICENSE`
  inside the installed directory.

## [v1.0.4] - 2026-05-19

### Added

- `000-docs/027-RL-REPT-v1.0.3-release-aar-2026-05-19.md` — release
  after-action report for the v1.0.3 ceremony cut. Documents the three
  v1.0.0 ceremony skips (Phase 1.6 `/validate-consistency`, Phase 7.5
  `/gist-auditor`, full `/repo-dress`) and how v1.0.3 closed them.

  Commit: `660e022`

## [v1.0.3] - 2026-05-19

Manual maintenance release via the full `/release` ceremony. Closes the
recurring version-drift finding from `/validate-consistency` and folds
in the post-v1.0 housekeeping that the auto-release workflow can't
handle (workspace package alignment, README install line update, formal
consistency audit doc).

### Added

- `000-docs/026-OD-CONS-validate-consistency-2026-05-19.md` — first
  formal cross-artifact consistency audit (1 Critical fixed here, 2
  Warning, 1 Info).

### Fixed

- **Version drift.** All 6 workspace `package.json` files +
  `version.txt` + `packages/kernel/src/version.ts` now aligned at the
  same released version. The auto-release workflow had been bumping
  root + `version.txt` only, leaving workspace packages at the prior
  version after each patch cut.
- README install instructions: replace the pre-publish
  `npm pack && npm install -g …-*.tgz` workaround with
  `npm install -g intentional-cognition-os` now that the package is
  live on npm.

### Changed

- Regenerated public GitHub gist
  (`gist.github.com/jeremylongshore/ea3205b…`) from the stale v0.5.0
  state to current v1.0.x state via `/gist-auditor` — operator audit
  refreshed, CHANGELOG section appended, npm badge added.

## [v1.0.2] - 2026-05-19

### Changed

- `packages/cli/tsup.config.ts` `onSuccess` now copies `README.md` and
  `LICENSE` from the repo root into `packages/cli/` so they ship in the
  npm tarball. The CLI directory does not own those files (canonical
  copies live at the repo root); copies are gitignored. Fixes the v1.0.0
  publish that was missing both (caught + fixed inline pre-publish,
  formalised in this commit).

  Commit: `6635489`

## [v1.0.1] - 2026-05-19

### Added

- `000-docs/025-RL-REPT-v1.0.0-release-aar-2026-05-19.md` — release
  after-action report for v1.0.0, documenting the ceremony, the two
  conditions raised by the gate, and lessons for future cuts.

  Commit: `d17e10e`

## [v1.0.0] - 2026-05-19

Historical release text, recorded 2026-05-19:

**First stable release.** All 10 epics complete. The system is operator-ready:
compiles a local-first knowledge base from raw sources, supports interactive
Q&A grounded in compiled wiki, runs multi-agent research tasks, and generates
durable artifacts — all with append-only audit traces (by protocol) and deterministic
control-plane invariants.

_2026-10-25 clarification: the release text above is historical, not a current readiness
assessment. Local integrity, ordering and rewrite detection follow the
[hash-chained trace protocol](https://github.com/jeremylongshore/bobs-big-brain-compiler/blob/main/packages/kernel/src/traces.ts); receipts do not establish
the truth of generated content._

### Added

- Benchmark suite covering all 5 operator commands (ingest, lint, render,
  compile, ask) with deterministic synthetic corpus + per-scenario timing
  (E10-B06).
- 500-source large-corpus run + 3× per-unit degradation gate, opt-in via
  `ICO_BENCH_LARGE_CORPUS=1`.
- Claude-gating pattern (`ANTHROPIC_API_KEY` + `ICO_BENCH_INCLUDE_CLAUDE=1`)
  for benchmark scenarios that spend tokens.
- v1.0 release-readiness gate document in `000-docs/024-OD-GATE-…`.

### Changed

- `runLint` and helpers moved from `packages/cli/src/commands/lint.ts` into
  `packages/compiler/src/lint.ts` for cross-package reuse. CLI keeps the
  commander wiring + human-readable report.
- `extractCitations` (citation eval) and `extractWikilinks` (lint) regex
  handling: per-call construction or explicit `lastIndex = 0` reset to
  eliminate module-level `/g` lastIndex bleed.

### Fixed

- `ico --version` now reads the CLI's own `package.json` instead of the
  hardcoded kernel constant. Resolves release-gate Condition 1.
- Wiki index built once per batch in `runEvals` (citation specs); previous
  behaviour rebuilt the index per spec, an O(N²) walk on large batches.
- All five package.json files (root, cli, kernel, compiler, types,
  benchmarks) and `version.txt` and `kernel/src/version.ts` aligned at
  the same version. Prior auto-release workflow had been bumping root +
  version.txt only.

### Verified at v1.0

- 1,210 tests pass across 5 packages (types 14, kernel 312, compiler 461,
  cli 384, benchmarks 39).
- Performance targets met with substantial headroom: ingest ~10 ms/file
  (target <2 s), lint ~10 ms over 30 wiki pages (target <30 s).
- 3× degradation gate at 10× corpus scale: ingest ratio 1.25×, lint
  ratio 0.33× (system gets faster per-unit via cache amortisation).

## [v0.22.2] - 2026-05-19

- fix(cli): read version from CLI package.json (release-gate C1) (#74) (8f05f5f)

## [v0.22.1] - 2026-05-19

- docs(gate): v1.0 release readiness gate — GO with two conditions (E10-B11) (#73) (14aff8c)

## [v0.22.0] - 2026-05-19

- feat(benchmarks): 500-source large-corpus run + 3× degradation gate (E10-B06 PR 5) (#72) (f7bd287)

## [v0.21.0] - 2026-05-18

- feat(benchmarks): compile + ask scenarios (E10-B06 PR 4) (#71) (625691e)

## [v0.20.0] - 2026-05-17

- feat(benchmarks): render scenario + Claude-gating pattern (E10-B06 PR 3) (#70) (caae18b)

## [v0.19.0] - 2026-05-17

- feat(compiler+benchmarks): lint scenario + extract lint to @ico/compiler (E10-B06 PR 2) (#69) (701e9d6)

## [v0.18.0] - 2026-05-17

- feat(benchmarks): scaffold perf benchmark suite with ingest scenario (E10-B06 PR 1) (#68) (555ad0d)

## [v0.17.0] - 2026-05-17

- fix(kernel): cache wiki index per batch + scope citation regexes (#67) (b84d915)
- feat(kernel): retrieval precision + citation eval handler (E10-B03) (#66) (94c04cc)
- feat(compiler+kernel+cli): compilation-quality eval suite (E10-B02) (#64) (b9cf9d0)
- test(types+cli): coverage uplift on ask, research-archive, types barrel (E10-B09) (#63) (1b1ffba)
- docs(status): real-metrics status doc rewrite (E10-B08) (#62) (eb2c2d1)
- feat(cli)+docs: npm package preparation (E10-B10) (#61) (146b50e)

## [v0.16.3] - 2026-05-16

- docs(readme+claude-md): finalize v1 operations docs (E10-B07) (#60) (c241ae5)

## [v0.16.2] - 2026-05-16

- feat(cli)+compiler: error handling hardening (E10-B05) (#59) (292face)

## [v0.16.1] - 2026-05-16

- feat(cli)+docs: trace coverage audit (E10-B04) (#58) (3c6af76)

## [v0.16.0] - 2026-05-16

- feat(kernel+cli): eval framework + YAML spec format (E10-B01) (#57) (1ebb918)

## [v0.15.1] - 2026-05-15

- test(compiler): recall pipeline integration test (E9-B12) (#55) (5a07c59)

## [v0.15.0] - 2026-05-15

- feat(compiler+cli): recall export to Anki TSV (E9-B11) (#54) (7d953c3)

## [v0.14.0] - 2026-05-15

- feat(kernel+cli): retention scoring and weak-area tracking (E9-B10) (#56) (42d591a)

## [v0.13.0] - 2026-05-15

- feat(kernel+compiler+cli): quiz runner (E9-B09) (#52) (b2c52ea)

## [v0.12.1] - 2026-05-14

- chore(sweep): disable dependabot, gitignore .arch/ and beads export-state (#51) (dfadfdb)

## [v0.12.0] - 2026-05-14

- feat(compiler+cli): recall card generator (E9-B08) (#49) (ecb472a)

## [v0.11.3] - 2026-05-14

- docs(claude-md): sync state to v0.11.2, drop removed gemini-review workflow (d6b9618)

## [v0.11.2] - 2026-05-13

- chore(ci): remove obsolete gemini-review workflow (switching to Gemini app) (#48) (e4cab5d)

## [v0.11.1] - 2026-05-02

- chore(test): install audit-harness v0.1.0 (P6 batch) (#38) (fcd5db8)

## [v0.11.0] - 2026-04-17

- feat(kernel+cli): research task archival (E9-B07) (#30) (a211e3a)

## [v0.10.0] - 2026-04-16

- feat(compiler): research orchestrator (E9-B06) (#29) (20132e0)

## [v0.9.3] - 2026-04-15

- build(deps-dev): Bump typescript-eslint from 8.58.0 to 8.58.1 (#23) (6b3a657)
- build(deps-dev): Bump eslint-plugin-simple-import-sort (#21) (bfe3941)

## [v0.9.2] - 2026-04-15

- build(deps-dev): Bump @types/node from 25.5.2 to 25.6.0 (#22) (7119fb4)
- build(deps-dev): Bump globals from 17.4.0 to 17.5.0 (#17) (73ffaa5)
- build(deps): Bump actions/checkout from 4 to 6 (#14) (f1fa055)
- build(deps): Bump actions/setup-node from 4 to 6 (#12) (3f4f0d5)

## [v0.9.1] - 2026-04-15

- docs(claude): refresh project state and lock in agent conventions (921ec77)

## [v0.9.0] - 2026-04-15

- feat(compiler): integrator agent for episodic research (E9-B05) (#28) (1e5811a)

## [v0.8.0] - 2026-04-15

- feat(compiler): skeptic agent for episodic research (E9-B04) (#27) (b8ac4aa)

## [v0.7.0] - 2026-04-15

- feat(compiler): summarizer agent for episodic research (E9-B03) (#26) (a3d020d)

## [v0.6.0] - 2026-04-15

- feat(compiler): collector agent for episodic research (E9-B02) (#24) (d63e6ad)

## [v0.5.1] - 2026-04-15

- chore(ci): replace retired npm audit endpoint with OSV scanner (#25) (5de3267)

## [v0.5.0] - 2026-04-09

- feat(kernel): cognitive procfs + CWP adversarial review (#11) (8e1e080)

## [v0.4.0] - 2026-04-09

- feat(cli): implement ico research command (E9-B01) (#10) (0813732)

## [v0.3.1] - 2026-04-08

- docs: fix CLAUDE.md accuracy — test count, CLI count, dep status (338ea73)

## [v0.3.0] - 2026-04-08

- feat: Epic 8 — Render, Promote, and Durable Artifact Operations (#9) (87dfcce)

## [v0.2.0] - 2026-04-07

- feat: Epic 7 — Retrieval, Ask Flow, and Citation-Aware Answers (a80e70a)

## [v0.1.9] - 2026-04-06

- Epic 6: Knowledge Compiler Core (#7) (bfeae46)

## [v0.1.8] - 2026-04-06

- Epic 5: Ingest Adapters and Source Identity (#6) (1a46491)

## [v0.1.7] - 2026-04-06

- Epic 2: Repo Foundation — 4 packages, real tooling, 36 tests (#4) (a5c5b76)

## [v0.1.6] - 2026-04-06

- build(deps): Bump actions/checkout from 4 to 6 (#5) (3cb176a)

## [v0.1.5] - 2026-04-06

- Epic 1: Canonical Design Pack — 14 Standards Documents + Standards Freeze (#3) (e11585e)

## [v0.1.4] - 2026-04-06

- docs: 10-epic execution plan with 117 beads, 6-auditor review, and audit remediation (c731f14)
- bd init: initialize beads issue tracking (9b92472)

## [v0.1.3] - 2026-04-03

- docs: master blueprint V2 rewrite + idea changelog (b8734dc)

## [v0.1.2] - 2026-04-03

- docs: replace stubs with full enterprise docs and master blueprint (8108ef6)

## [v0.1.1] - 2026-04-03

- build(deps): Bump actions/setup-node from 4 to 6 (#2) (b7ca6d7)
- build(deps): Bump actions/checkout from 4 to 6 (#1) (b604b0d)

## [v0.1.0] - 2026-04-03

- chore: add pnpm-lock.yaml for CI cache (d9bed60)
- chore: add package.json with packageManager for CI (0214316)
- feat: initial project setup with full governance (015be55)

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-04-02

### Added

- Initial project setup with full governance
- README, LICENSE, CODE_OF_CONDUCT, CONTRIBUTING, SECURITY, SUPPORT
- CI/CD workflows (lint, test, release automation)
- Enterprise documentation set (6-doc planning suite)
- GitHub issue templates and PR template
- Dependabot configuration
- EditorConfig and gitattributes

[Unreleased]: https://github.com/jeremylongshore/bobs-big-brain-compiler/compare/v1.22.0...HEAD
[0.1.0]: https://github.com/jeremylongshore/bobs-big-brain-compiler/releases/tag/v0.1.0
