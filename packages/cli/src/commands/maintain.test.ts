import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaudeClient } from '@ico/compiler';
import { closeDatabase, initDatabase, registerMount, registerSource } from '@ico/kernel';
import { err, ok } from '@ico/types';

import {
  buildMaintenanceRawPath,
  createMeteredMaintenanceClient,
  type MaintenanceReceipt,
  readLatestMaintenanceReceipt,
  readmitExcludedSources,
  relocateMount,
  retireRemovedSources,
  runMaintenance,
  scanMountedSources,
  writeMaintenanceReceipt,
} from './maintain.js';

function maintenanceOf(metadata: string | undefined): Record<string, unknown> {
  const parsed = JSON.parse(metadata ?? '{}') as { maintenance?: Record<string, unknown> };
  return parsed.maintenance ?? {};
}

function hash(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

describe('ico maintain planning', () => {
  let root: string;
  let workspace: string;
  let mounted: string;
  let savedTeamkbLock: string | undefined;
  let savedProvider: string | undefined;
  let savedMiniMaxKey: string | undefined;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ico-maintain-'));
    workspace = join(root, 'brain');
    mounted = join(root, 'mounted');
    mkdirSync(join(workspace, '.ico'), { recursive: true });
    mkdirSync(join(workspace, 'raw', 'notes'), { recursive: true });
    mkdirSync(mounted, { recursive: true });
    savedTeamkbLock = process.env['TEAMKB_LOCK'];
    savedProvider = process.env['ICO_PROVIDER'];
    savedMiniMaxKey = process.env['MINIMAX_API_KEY'];
    process.env['TEAMKB_LOCK'] = join(root, '.write.lock');
    process.env['ICO_PROVIDER'] = 'minimax';
    process.env['MINIMAX_API_KEY'] = 'test-key';
  });

  afterEach(() => {
    if (savedTeamkbLock === undefined) delete process.env['TEAMKB_LOCK'];
    else process.env['TEAMKB_LOCK'] = savedTeamkbLock;
    if (savedProvider === undefined) delete process.env['ICO_PROVIDER'];
    else process.env['ICO_PROVIDER'] = savedProvider;
    if (savedMiniMaxKey === undefined) delete process.env['MINIMAX_API_KEY'];
    else process.env['MINIMAX_API_KEY'] = savedMiniMaxKey;
    rmSync(root, { recursive: true, force: true });
  });

  it('discovers uppercase Markdown and separates policy blocks from legacy no-ops', () => {
    const dbResult = initDatabase(join(workspace, '.ico', 'state.db'));
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      const mountResult = registerMount(db, 'live-repo', mounted);
      expect(mountResult.ok).toBe(true);
      if (!mountResult.ok) return;

      writeFileSync(join(mounted, 'UPPER.MD'), '# Newly visible\n', 'utf-8');
      writeFileSync(join(mounted, 'blocked.md'), 'SSN: 123-45-6789\n', 'utf-8');
      writeFileSync(join(mounted, 'known.md'), '# Known\n', 'utf-8');
      writeFileSync(join(workspace, 'raw', 'notes', 'known.md'), '# Known\n', 'utf-8');

      const source = registerSource(db, {
        path: 'raw/notes/known.md',
        type: 'markdown',
        hash: hash('# Known\n'),
      });
      expect(source.ok).toBe(true);
      if (!source.ok) return;
      db.prepare(
        `INSERT INTO compilations
          (id, source_id, type, output_path, compiled_at, model, tokens_used)
         VALUES (?, ?, 'summary', ?, ?, 'MiniMax-M3', 100)`,
      ).run(randomUUID(), source.value.id, 'wiki/sources/known.md', new Date().toISOString());

      const scan = scanMountedSources(db, workspace);
      expect(scan.counts.files).toBe(3);
      expect(scan.counts.new).toBe(1);
      expect(scan.counts.policyBlocked).toBe(1);
      expect(scan.counts.legacyUnchanged).toBe(1);
      expect(scan.candidates).toHaveLength(1);
      expect(scan.candidates[0]?.originPath).toBe(join(mounted, 'UPPER.MD'));
      expect(scan.candidates[0]?.rawPath).toMatch(/\.md$/);
    } finally {
      closeDatabase(db);
    }
  });

  it('uses mount identity and relative path to prevent basename collisions', () => {
    const mount = { id: randomUUID(), name: 'repo' };
    const first = buildMaintenanceRawPath(mount, 'docs/README.MD');
    const second = buildMaintenanceRawPath(mount, 'examples/README.MD');

    expect(first).not.toBe(second);
    expect(first).toMatch(/^raw\/notes\/repo-readme-[0-9a-f]{12}\.md$/);
    expect(second).toMatch(/^raw\/notes\/repo-readme-[0-9a-f]{12}\.md$/);
  });

  it('treats a current summary as complete even if stale exclusion metadata remains', () => {
    const dbResult = initDatabase(join(workspace, '.ico', 'state.db'));
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      const mountResult = registerMount(db, 'live-repo', mounted);
      expect(mountResult.ok).toBe(true);
      if (!mountResult.ok) return;
      const content = '# Current governed source\n';
      const relativePath = 'current.md';
      const rawPath = buildMaintenanceRawPath(mountResult.value, relativePath);
      writeFileSync(join(mounted, relativePath), content, 'utf-8');
      writeFileSync(join(workspace, rawPath), content, 'utf-8');
      const source = registerSource(db, {
        path: rawPath,
        mountId: mountResult.value.id,
        type: 'markdown',
        hash: hash(content),
        metadata: {
          maintenance: {
            mountId: mountResult.value.id,
            mountName: mountResult.value.name,
            relativePath,
            originPath: join(mounted, relativePath),
            completedHash: hash(content),
            excludedReason: 'compile_validation',
          },
        },
      });
      expect(source.ok).toBe(true);
      if (!source.ok) return;
      db.prepare(
        `INSERT INTO compilations
          (id, source_id, type, output_path, compiled_at, model, tokens_used)
         VALUES (?, ?, 'summary', ?, ?, 'MiniMax-M3', 100)`,
      ).run(randomUUID(), source.value.id, 'wiki/sources/current.md', new Date().toISOString());

      const scan = scanMountedSources(db, workspace);
      expect(scan.counts.unchanged).toBe(1);
      expect(scan.counts.governedExcluded).toBe(0);
      expect(scan.candidates).toHaveLength(0);
    } finally {
      closeDatabase(db);
    }
  });

  it('marks an old mount as stale only when the operator enables an age limit', () => {
    const dbResult = initDatabase(join(workspace, '.ico', 'state.db'));
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      const mountResult = registerMount(db, 'static-papers', mounted);
      expect(mountResult.ok).toBe(true);
      writeFileSync(join(mounted, 'paper.md'), '# Old but valid\n', 'utf-8');
      const mtime = new Date('2026-01-01T00:00:00.000Z');
      const nowMs = new Date('2026-01-20T00:00:00.000Z').getTime();
      utimesSync(join(mounted, 'paper.md'), mtime, mtime);

      expect(scanMountedSources(db, workspace, { nowMs }).staleMounts).toEqual([]);
      expect(scanMountedSources(db, workspace, { nowMs, maxInputAgeDays: 7 }).staleMounts).toEqual([
        'static-papers',
      ]);
    } finally {
      closeDatabase(db);
    }
  });

  it('honors Git ignore rules without traversing an unreadable ignored scratch directory', () => {
    expect(spawnSync('git', ['init', '-q', mounted]).status).toBe(0);
    writeFileSync(join(mounted, '.gitignore'), 'scratch/\n', 'utf-8');
    writeFileSync(join(mounted, 'VISIBLE.MD'), '# Governed source\n', 'utf-8');
    const scratch = join(mounted, 'scratch');
    mkdirSync(scratch);
    writeFileSync(join(scratch, 'private.md'), '# Not a source\n', 'utf-8');
    chmodSync(scratch, 0o000);

    const dbResult = initDatabase(join(workspace, '.ico', 'state.db'));
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      expect(registerMount(db, 'git-repo', mounted).ok).toBe(true);
      const scan = scanMountedSources(db, workspace);
      expect(scan.counts.files).toBe(1);
      expect(scan.counts.new).toBe(1);
      expect(scan.candidates[0]?.originPath).toBe(join(mounted, 'VISIBLE.MD'));
    } finally {
      chmodSync(scratch, 0o700);
      closeDatabase(db);
    }
  });

  it('writes latest and history receipts atomically', () => {
    const receipt: MaintenanceReceipt = {
      schemaVersion: 4,
      compileScope: 'mounted-source',
      runId: '2026-08-16T00-00-00-000Z',
      startedAt: '2026-08-16T00:00:00.000Z',
      finishedAt: '2026-08-16T00:00:01.000Z',
      status: 'verified_noop',
      workspace,
      model: null,
      scan: {
        mounts: [],
        counts: {
          mounts: 0,
          files: 0,
          unchanged: 0,
          legacyUnchanged: 0,
          policyBlocked: 0,
          governedExcluded: 0,
          new: 0,
          changed: 0,
          pending: 0,
          removed: 0,
          retired: 0,
          revived: 0,
        },
        removedOrigins: [],
        revivedSourceIds: [],
        staleMounts: [],
        missingMounts: [],
      },
      rawPaths: [],
      plannedAffectedTypes: [],
      compilationRowsAdded: 0,
      projectedCostUsd: null,
      progress: {
        eligible: 0,
        selected: 0,
        processed: 0,
        governedExcluded: 0,
        failed: 0,
        remaining: 0,
      },
      inference: {
        billingMode: 'metered',
        operations: 0,
        inputTokens: 0,
        outputTokens: 0,
        actualCostUsd: 0,
        spentTodayBeforeUsd: 0,
        spentTodayAfterUsd: 0,
        dailyCeilingUsd: 1,
      },
      errorCode: null,
      error: null,
    };

    writeMaintenanceReceipt(workspace, receipt);
    expect(readLatestMaintenanceReceipt(workspace)).toEqual(receipt);

    const receiptRoot = join(workspace, '.ico', 'maintenance');
    const history = join(receiptRoot, 'receipts');
    chmodSync(receiptRoot, 0o755);
    chmodSync(history, 0o755);
    writeMaintenanceReceipt(workspace, receipt);
    expect(statSync(receiptRoot).mode & 0o777).toBe(0o700);
    expect(statSync(history).mode & 0o777).toBe(0o700);
  });

  it('emits a verified_noop terminal receipt for a clean hash-complete mount', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      const mountResult = registerMount(db, 'live-repo', mounted);
      expect(mountResult.ok).toBe(true);
      writeFileSync(join(mounted, 'known.md'), '# Known\n', 'utf-8');
      writeFileSync(join(workspace, 'raw', 'notes', 'known.md'), '# Known\n', 'utf-8');
      const source = registerSource(db, {
        path: 'raw/notes/known.md',
        type: 'markdown',
        hash: hash('# Known\n'),
      });
      expect(source.ok).toBe(true);
      if (!source.ok) return;
      db.prepare(
        `INSERT INTO compilations
          (id, source_id, type, output_path, compiled_at, model, tokens_used)
         VALUES (?, ?, 'summary', ?, ?, 'MiniMax-M3', 100)`,
      ).run(randomUUID(), source.value.id, 'wiki/sources/known.md', new Date().toISOString());
    } finally {
      closeDatabase(db);
    }

    const receipt = await runMaintenance(workspace, dbPath, {
      scanOnly: true,
      lockWaitSeconds: '1',
    });
    expect(receipt.status).toBe('verified_noop');
    expect(receipt.errorCode).toBeNull();
    expect(receipt.scan.counts.legacyUnchanged).toBe(1);
    expect(readLatestMaintenanceReceipt(workspace)).toEqual(receipt);
  });

  it('writes an incremental raw-path manifest for clean pending work in scan-only mode', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      expect(registerMount(db, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'NEW.MD'), '# Pending\n', 'utf-8');
    } finally {
      closeDatabase(db);
    }

    const receipt = await runMaintenance(workspace, dbPath, {
      scanOnly: true,
      lockWaitSeconds: '1',
    });
    expect(receipt.status).toBe('failure');
    expect(receipt.errorCode).toBe('scan_found_pending_work');
    expect(receipt.scan.counts.new).toBe(1);
    expect(receipt.rawPaths).toHaveLength(1);
    expect(receipt.rawPaths[0]).toMatch(/^raw\/notes\/live-repo-new-[0-9a-f]{12}\.md$/);
    expect(readLatestMaintenanceReceipt(workspace)).toEqual(receipt);
  });

  it('processes a bounded batch, receipts exact calls once, and leaves honest remaining work', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'a.md'), '# Alpha\nA durable alpha decision.\n', 'utf-8');
      writeFileSync(join(mounted, 'b.md'), '# Beta\nA durable beta decision.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }

    let call = 0;
    const fakeClient: ClaudeClient = {
      createCompletion: vi.fn(() => {
        call++;
        const content = `---\ntype: source-summary\nid: 11111111-1111-4111-8111-111111111111\ntitle: Bounded Source\nsource_id: 22222222-2222-4222-8222-222222222222\nsource_path: raw/notes/source.md\ncompiled_at: 2026-08-16T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: abc123\n---\n\n## Summary\n\nThis source records a durable decision with enough grounded detail for deterministic validation.`;
        return Promise.resolve(
          ok({
            content,
            inputTokens: 120,
            outputTokens: 60,
            model: 'MiniMax-M3',
            stopReason: 'stop',
          }),
        );
      }),
    };

    const receipt = await runMaintenance(
      workspace,
      dbPath,
      {
        maxCandidates: '1',
        dailyCeilingUsd: '10',
        debounceSeconds: '0',
        lockWaitSeconds: '1',
      },
      { createClient: () => fakeClient },
    );

    expect(receipt.status).toBe('partial');
    expect(receipt.compileScope).toBe('mounted-source');
    expect(receipt.progress).toMatchObject({
      eligible: 2,
      selected: 1,
      processed: 1,
      failed: 0,
      remaining: 1,
    });
    expect(receipt.inference).toMatchObject({
      billingMode: 'metered',
      operations: 1,
      inputTokens: 120,
      outputTokens: 60,
    });
    expect(call).toBe(1);
    expect(receipt.inference.actualCostUsd).toBeGreaterThan(0);

    const verifyResult = initDatabase(dbPath);
    expect(verifyResult.ok).toBe(true);
    if (!verifyResult.ok) return;
    try {
      const operations = verifyResult.value
        .prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM inference_operations')
        .get();
      expect(operations?.n).toBe(1);
      const scan = scanMountedSources(verifyResult.value, workspace);
      expect(scan.candidates).toHaveLength(1);
      expect(scan.counts.unchanged).toBe(1);
    } finally {
      closeDatabase(verifyResult.value);
    }
  });

  it('checkpoints the final source batch without aggregate extract or corpus-wide passes', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'only.md'), '# Only\nOne final durable source.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }

    let call = 0;
    const fakeClient: ClaudeClient = {
      createCompletion: vi.fn(() => {
        call++;
        if (call > 1) throw new Error('unexpected aggregate provider call');
        const content = `---\ntype: source-summary\nid: 11111111-1111-4111-8111-111111111111\ntitle: Final Source\nsource_id: 22222222-2222-4222-8222-222222222222\nsource_path: raw/notes/source.md\ncompiled_at: 2026-08-16T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: abc123\n---\n\n## Summary\n\nThis final source records a durable decision with enough grounded detail for deterministic validation.`;
        return Promise.resolve(
          ok({
            content,
            inputTokens: 100,
            outputTokens: 50,
            model: 'MiniMax-M3',
            stopReason: 'stop',
          }),
        );
      }),
    };

    const receipt = await runMaintenance(
      workspace,
      dbPath,
      {
        maxCandidates: '10',
        dailyCeilingUsd: '10',
        debounceSeconds: '0',
        lockWaitSeconds: '1',
      },
      { createClient: () => fakeClient },
    );

    expect(receipt.status).toBe('compiled');
    expect(receipt.compileScope).toBe('mounted-source');
    expect(receipt.progress.remaining).toBe(0);
    expect(receipt.plannedAffectedTypes).toEqual(['summary', 'summary']);
    expect(receipt.inference.operations).toBe(1);
    expect(call).toBe(1);
  });

  it('resumes from an existing receipted summary without another provider call', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'resume.md'), '# Resume\nA durable resumable source.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }

    const summaryClient: ClaudeClient = {
      createCompletion: vi.fn(() =>
        Promise.resolve(
          ok({
            content: `---\ntype: source-summary\nid: 11111111-1111-4111-8111-111111111111\ntitle: Resume Source\nsource_id: 22222222-2222-4222-8222-222222222222\nsource_path: raw/notes/source.md\ncompiled_at: 2026-08-16T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: abc123\n---\n\n## Summary\n\nThis source records a durable checkpoint that a later maintenance run can safely reuse.`,
            inputTokens: 100,
            outputTokens: 50,
            model: 'MiniMax-M3',
            stopReason: 'stop',
          }),
        ),
      ),
    };
    const first = await runMaintenance(
      workspace,
      dbPath,
      {
        maxCandidates: '1',
        dailyCeilingUsd: '10',
        debounceSeconds: '0',
        lockWaitSeconds: '1',
      },
      { createClient: () => summaryClient },
    );
    expect(first.status).toBe('compiled');

    const resetResult = initDatabase(dbPath);
    expect(resetResult.ok).toBe(true);
    if (!resetResult.ok) return;
    try {
      const row = resetResult.value
        .prepare<
          [],
          { id: string; metadata: string }
        >("SELECT id, metadata FROM sources WHERE path LIKE 'raw/notes/live-repo-resume-%'")
        .get();
      expect(row).toBeDefined();
      if (row === undefined) return;
      const metadata = JSON.parse(row.metadata) as {
        maintenance?: { completedHash?: string; excludedReason?: string };
      };
      if (metadata.maintenance !== undefined) {
        delete metadata.maintenance.completedHash;
        delete metadata.maintenance.excludedReason;
      }
      resetResult.value
        .prepare('UPDATE sources SET metadata = ? WHERE id = ?')
        .run(JSON.stringify(metadata), row.id);
    } finally {
      closeDatabase(resetResult.value);
    }

    const provider = vi.fn(() => Promise.reject(new Error('must not be called')));
    const resumed = await runMaintenance(
      workspace,
      dbPath,
      {
        maxCandidates: '1',
        dailyCeilingUsd: '10',
        debounceSeconds: '0',
        lockWaitSeconds: '1',
      },
      { createClient: () => ({ createCompletion: provider }) },
    );

    expect(resumed.status).toBe('compiled');
    expect(resumed.progress).toMatchObject({ processed: 1, failed: 0, remaining: 0 });
    expect(resumed.plannedAffectedTypes).toEqual([]);
    expect(resumed.inference.operations).toBe(0);
    expect(provider).not.toHaveBeenCalled();
  });

  it('recompiles a changed mounted source and then reaches a true hash-complete no-op', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'changing.md'), '# Version one\nOriginal truth.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }

    let call = 0;
    const provider = vi.fn(() => {
      call++;
      return Promise.resolve(
        ok({
          content: `---\ntype: source-summary\nid: ${randomUUID()}\ntitle: Changing Source\nsource_id: ${randomUUID()}\nsource_path: model-invented.md\ncompiled_at: 2026-08-18T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: model-invented\n---\n\n## Summary\n\nThis summary is long enough for deterministic validation and records provider call ${call}.`,
          inputTokens: 100,
          outputTokens: 50,
          model: 'MiniMax-M3',
          stopReason: 'stop',
        }),
      );
    });
    const options = {
      maxCandidates: '1',
      dailyCeilingUsd: '10',
      debounceSeconds: '0',
      lockWaitSeconds: '1',
    };

    const first = await runMaintenance(workspace, dbPath, options, {
      createClient: () => ({ createCompletion: provider }),
    });
    expect(first.status).toBe('compiled');
    expect(call).toBe(1);

    const changedContent = '# Version two\nReplacement truth.\n';
    writeFileSync(join(mounted, 'changing.md'), changedContent, 'utf-8');
    const second = await runMaintenance(workspace, dbPath, options, {
      createClient: () => ({ createCompletion: provider }),
    });

    expect(second.status).toBe('compiled');
    expect(second.scan.counts.changed).toBe(1);
    expect(second.compilationRowsAdded).toBe(1);
    expect(second.inference.operations).toBe(1);
    expect(call).toBe(2);
    const verifySummaryResult = initDatabase(dbPath);
    expect(verifySummaryResult.ok).toBe(true);
    if (!verifySummaryResult.ok) return;
    let latestSummaryPath: string;
    try {
      const latest = verifySummaryResult.value
        .prepare<
          [],
          { output_path: string }
        >("SELECT output_path FROM compilations WHERE type = 'summary' ORDER BY compiled_at DESC LIMIT 1")
        .get();
      expect(latest).toBeDefined();
      if (latest === undefined) return;
      latestSummaryPath = latest.output_path;
    } finally {
      closeDatabase(verifySummaryResult.value);
    }
    expect(readFileSync(join(workspace, latestSummaryPath), 'utf-8')).toContain(
      `content_hash: ${hash(changedContent)}`,
    );

    const verified = await runMaintenance(workspace, dbPath, {
      scanOnly: true,
      lockWaitSeconds: '1',
    });
    expect(verified.status).toBe('verified_noop');
    expect(verified.scan.counts.pending).toBe(0);
    expect(verified.progress.remaining).toBe(0);
  });

  it('treats a one-off provider timeout as partial, but fails when the same source times out again', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'a.md'), '# Alpha\nA durable alpha decision.\n', 'utf-8');
      writeFileSync(join(mounted, 'b.md'), '# Beta\nA durable beta decision.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }

    const summary = () =>
      ok({
        content: `---\ntype: source-summary\nid: ${randomUUID()}\ntitle: Transient Source\nsource_id: ${randomUUID()}\nsource_path: raw/notes/source.md\ncompiled_at: 2026-12-10T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: abc123\n---\n\n## Summary\n\nThis source records a durable decision with enough grounded detail for deterministic validation.`,
        inputTokens: 120,
        outputTokens: 60,
        model: 'MiniMax-M3',
        stopReason: 'stop',
      });
    // Times out on any request about the beta source; everything else succeeds.
    const flaky = (failure: string): ClaudeClient => ({
      createCompletion: vi.fn((...args: unknown[]) =>
        Promise.resolve(
          JSON.stringify(args).includes('beta decision') ? err(new Error(failure)) : summary(),
        ),
      ),
    });
    const options = {
      maxCandidates: '5',
      dailyCeilingUsd: '10',
      debounceSeconds: '0',
      lockWaitSeconds: '1',
    };

    const first = await runMaintenance(workspace, dbPath, options, {
      createClient: () => flaky('Provider API request timed out'),
    });
    expect(first.status).toBe('partial');
    expect(first.errorCode).toBe('source_compile_transient');
    expect(first.progress.failed).toBe(1);
    expect(first.transientFailures).toHaveLength(1);
    expect(first.transientFailures?.[0]).toMatch(/b-[0-9a-f]+\.md$|b\.md$/);

    // The same source times out again while new work compiles: no longer transient.
    writeFileSync(join(mounted, 'c.md'), '# Gamma\nA durable gamma decision.\n', 'utf-8');
    const second = await runMaintenance(workspace, dbPath, options, {
      createClient: () => flaky('Provider API request timed out'),
    });
    expect(second.status).toBe('failure');
    expect(second.errorCode).toBe('source_compile_failed');

    // A healthy provider clears the backlog.
    const third = await runMaintenance(workspace, dbPath, options, {
      createClient: () => ({ createCompletion: vi.fn(() => Promise.resolve(summary())) }),
    });
    expect(third.status).toBe('compiled');
    expect(third.errorCode).toBeNull();
    expect(third.transientFailures).toBeUndefined();
  });

  it('still fails a run whose only failure is not a transient provider error', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'a.md'), '# Alpha\nA durable alpha decision.\n', 'utf-8');
      writeFileSync(join(mounted, 'b.md'), '# Beta\nA durable beta decision.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }
    const client: ClaudeClient = {
      createCompletion: vi.fn((...args: unknown[]) =>
        Promise.resolve(
          JSON.stringify(args).includes('beta decision')
            ? err(new Error('MiniMax API bad_request_error (HTTP 400)'))
            : ok({
                content: `---\ntype: source-summary\nid: ${randomUUID()}\ntitle: Alpha\nsource_id: ${randomUUID()}\nsource_path: raw/notes/source.md\ncompiled_at: 2026-12-10T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: abc123\n---\n\n## Summary\n\nThis source records a durable decision with enough grounded detail for deterministic validation.`,
                inputTokens: 120,
                outputTokens: 60,
                model: 'MiniMax-M3',
                stopReason: 'stop',
              }),
        ),
      ),
    };
    const receipt = await runMaintenance(
      workspace,
      dbPath,
      { maxCandidates: '5', dailyCeilingUsd: '10', debounceSeconds: '0', lockWaitSeconds: '1' },
      { createClient: () => client },
    );
    expect(receipt.status).toBe('failure');
    expect(receipt.errorCode).toBe('source_compile_failed');
  });

  it('does not let an older path-level summary mask a failed changed-source recompile', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'failure.md'), '# Version one\nOriginal truth.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }

    const validClient: ClaudeClient = {
      createCompletion: vi.fn(() =>
        Promise.resolve(
          ok({
            content: `---\ntype: source-summary\nid: ${randomUUID()}\ntitle: Failure Source\nsource_id: ${randomUUID()}\nsource_path: model-invented.md\ncompiled_at: 2026-08-18T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: model-invented\n---\n\n## Summary\n\nThis initial source summary is long enough for deterministic validation.`,
            inputTokens: 100,
            outputTokens: 50,
            model: 'MiniMax-M3',
            stopReason: 'stop',
          }),
        ),
      ),
    };
    const options = {
      maxCandidates: '1',
      dailyCeilingUsd: '10',
      debounceSeconds: '0',
      lockWaitSeconds: '1',
    };
    expect(
      (await runMaintenance(workspace, dbPath, options, { createClient: () => validClient }))
        .status,
    ).toBe('compiled');

    writeFileSync(join(mounted, 'failure.md'), '# Version two\nReplacement truth.\n', 'utf-8');
    const failed = await runMaintenance(workspace, dbPath, options, {
      createClient: () => ({
        createCompletion: vi.fn(() => Promise.resolve(err(new Error('provider unavailable')))),
      }),
    });
    expect(failed.status).toBe('failure');
    expect(failed.errorCode).toBe('compile_failed');

    const finalContent = '# Version three\nFinal replacement truth.\n';
    writeFileSync(join(mounted, 'failure.md'), finalContent, 'utf-8');
    const failedAgain = await runMaintenance(workspace, dbPath, options, {
      createClient: () => ({
        createCompletion: vi.fn(() => Promise.resolve(err(new Error('provider unavailable')))),
      }),
    });
    expect(failedAgain.status).toBe('failure');
    expect(failedAgain.errorCode).toBe('compile_failed');

    const verifyResult = initDatabase(dbPath);
    expect(verifyResult.ok).toBe(true);
    if (!verifyResult.ok) return;
    try {
      const scan = scanMountedSources(verifyResult.value, workspace);
      expect(scan.candidates).toHaveLength(1);
      expect(scan.counts.changed + scan.counts.pending).toBe(1);
    } finally {
      closeDatabase(verifyResult.value);
    }

    // The failed run already registered the replacement hash. Its next scan is
    // therefore `pending`, not `changed`; the old path-level summary must still
    // not be accepted as a resumable checkpoint for this current source row.
    const recovered = await runMaintenance(workspace, dbPath, options, {
      createClient: () => validClient,
    });
    expect(recovered.status).toBe('compiled');
    expect(recovered.scan.counts.pending).toBe(1);
    expect(recovered.compilationRowsAdded).toBe(1);
    expect(recovered.inference.operations).toBe(1);

    const replacementHash = hash(finalContent);
    const recoveredDbResult = initDatabase(dbPath);
    expect(recoveredDbResult.ok).toBe(true);
    if (!recoveredDbResult.ok) return;
    try {
      const currentSummary = recoveredDbResult.value
        .prepare<[string], { output_path: string }>(
          `SELECT c.output_path
             FROM sources AS s
             JOIN compilations AS c ON c.source_id = s.id
            WHERE s.hash = ? AND c.type = 'summary' AND c.stale = 0
            LIMIT 1`,
        )
        .get(replacementHash);
      expect(currentSummary).toBeDefined();
      if (currentSummary === undefined) return;
      expect(readFileSync(join(workspace, currentSummary.output_path), 'utf-8')).toContain(
        `content_hash: ${replacementHash}`,
      );
    } finally {
      closeDatabase(recoveredDbResult.value);
    }

    const verified = await runMaintenance(workspace, dbPath, {
      scanOnly: true,
      lockWaitSeconds: '1',
    });
    expect(verified.status).toBe('verified_noop');
    expect(verified.scan.counts.pending).toBe(0);
  });

  it('refuses a provider call before its worst case can cross the runtime ceiling', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      const provider = vi.fn(() =>
        Promise.resolve(
          ok({
            content: 'unused',
            inputTokens: 1,
            outputTokens: 1,
            model: 'MiniMax-M3',
            stopReason: 'stop',
          }),
        ),
      );
      const metered = createMeteredMaintenanceClient(
        { createCompletion: provider },
        {
          db: dbResult.value,
          runId: 'runtime-ceiling-test',
          model: 'MiniMax-M3',
          dailyCeilingUsd: 0.000001,
          spentTodayBeforeUsd: 0,
          operationType: () => 'summary',
        },
      );

      const result = await metered.client.createCompletion('system', 'prompt', {
        model: 'MiniMax-M3',
        maxTokens: 4096,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.message).toContain('INFERENCE_BUDGET_EXCEEDED');
      expect(provider).not.toHaveBeenCalled();
      expect(metered.state.operations).toBe(0);
      const operations = dbResult.value
        .prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM inference_operations')
        .get();
      expect(operations?.n).toBe(0);
    } finally {
      closeDatabase(dbResult.value);
    }
  });

  it('runs unmetered work, preserves the batch bound, and writes an unmetered receipt', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    try {
      expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      writeFileSync(join(mounted, 'a.md'), '# Alpha\nA durable alpha decision.\n', 'utf-8');
      writeFileSync(join(mounted, 'b.md'), '# Beta\nA durable beta decision.\n', 'utf-8');
    } finally {
      closeDatabase(dbResult.value);
    }

    const provider = vi.fn(() =>
      Promise.resolve(
        ok({
          content: `---\ntype: source-summary\nid: 11111111-1111-4111-8111-111111111111\ntitle: Unmetered Source\nsource_id: 22222222-2222-4222-8222-222222222222\nsource_path: raw/notes/source.md\ncompiled_at: 2026-08-18T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: abc123\n---\n\n## Summary\n\nThis source records a durable decision with enough grounded detail for deterministic validation.`,
          inputTokens: 120,
          outputTokens: 60,
          model: 'MiniMax-M3',
          stopReason: 'stop',
        }),
      ),
    );

    const receipt = await runMaintenance(
      workspace,
      dbPath,
      {
        billingMode: 'unmetered',
        maxCandidates: '1',
        debounceSeconds: '0',
        lockWaitSeconds: '1',
      },
      { createClient: () => ({ createCompletion: provider }) },
    );

    expect(receipt.status).toBe('partial');
    expect(receipt.progress).toMatchObject({
      eligible: 2,
      selected: 1,
      processed: 1,
      remaining: 1,
    });
    expect(receipt.inference).toMatchObject({
      billingMode: 'unmetered',
      dailyCeilingUsd: null,
      operations: 1,
      inputTokens: 120,
      outputTokens: 60,
    });
    expect(receipt.inference.actualCostUsd).toBeGreaterThan(0);
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('rejects a contradictory unmetered mode plus daily ceiling', async () => {
    await expect(
      runMaintenance(workspace, join(workspace, '.ico', 'state.db'), {
        billingMode: 'unmetered',
        dailyCeilingUsd: '1',
      }),
    ).rejects.toThrow(/cannot be combined/);
  });

  it('cannot emit success when a registered mount is missing', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      expect(registerMount(db, 'missing-repo', mounted).ok).toBe(true);
    } finally {
      closeDatabase(db);
    }
    rmSync(mounted, { recursive: true, force: true });

    const receipt = await runMaintenance(workspace, dbPath, {
      scanOnly: true,
      lockWaitSeconds: '1',
    });
    expect(receipt.status).toBe('failure');
    expect(receipt.errorCode).toBe('missing_mount');
  });

  it('reports a scan failure distinctly from write-lock contention', async () => {
    const dbPath = join(workspace, '.ico', 'state.db');
    const dbResult = initDatabase(dbPath);
    expect(dbResult.ok).toBe(true);
    if (!dbResult.ok) return;
    const db = dbResult.value;
    try {
      expect(registerMount(db, 'unreadable', mounted).ok).toBe(true);
    } finally {
      closeDatabase(db);
    }
    chmodSync(mounted, 0o000);
    try {
      const receipt = await runMaintenance(workspace, dbPath, {
        scanOnly: true,
        lockWaitSeconds: '1',
      });
      expect(receipt.status).toBe('failure');
      expect(receipt.errorCode).toBe('scan_failed');
      expect(receipt.error).toMatch(/permission denied|EACCES/i);
    } finally {
      chmodSync(mounted, 0o700);
    }
  });

  const dbPath = (): string => join(workspace, '.ico', 'state.db');
  const summaryClient = (): { client: ClaudeClient; calls: () => number } => {
    let calls = 0;
    const client: ClaudeClient = {
      createCompletion: vi.fn(() => {
        calls++;
        const content = `---\ntype: source-summary\nid: 11111111-1111-4111-8111-111111111111\ntitle: Retire Source\nsource_id: 22222222-2222-4222-8222-222222222222\nsource_path: raw/notes/source.md\ncompiled_at: 2026-10-18T00:00:00.000Z\nmodel: MiniMax-M3\ncontent_hash: abc123\n---\n\n## Summary\n\nThis source records a durable decision with enough grounded detail for deterministic validation.`;
        return Promise.resolve(
          ok({
            content,
            inputTokens: 100,
            outputTokens: 50,
            model: 'MiniMax-M3',
            stopReason: 'stop',
          }),
        );
      }),
    };
    return { client, calls: () => calls };
  };
  const maintain = (client: ClaudeClient): Promise<MaintenanceReceipt> =>
    runMaintenance(
      workspace,
      dbPath(),
      { maxCandidates: '10', dailyCeilingUsd: '10', debounceSeconds: '0', lockWaitSeconds: '1' },
      { createClient: () => client },
    );
  describe('retiring removed sources', () => {
    const reason = 'Moved into the private legal library; removal was intended';

    beforeEach(async () => {
      mkdirSync(join(workspace, 'audit'), { recursive: true });
      writeFileSync(
        join(workspace, 'audit', 'log.md'),
        '# ICO Audit Log\n\n| Timestamp | Operation | Summary |\n|-----------|-----------|---------|\n',
        'utf-8',
      );
      const dbResult = initDatabase(dbPath());
      expect(dbResult.ok).toBe(true);
      if (!dbResult.ok) return;
      try {
        expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      } finally {
        closeDatabase(dbResult.value);
      }
      writeFileSync(join(mounted, 'kept.md'), '# Kept\nA durable kept decision.\n', 'utf-8');
      writeFileSync(join(mounted, 'gone.md'), '# Gone\nA durable gone decision.\n', 'utf-8');
      expect((await maintain(summaryClient().client)).status).toBe('compiled');
      rmSync(join(mounted, 'gone.md'));
    });

    it('unblocks maintenance with a receipted retirement and recompiles a source that returns', async () => {
      const blocked = await maintain(summaryClient().client);
      expect(blocked.errorCode).toBe('removed_source_requires_retirement');
      expect(blocked.scan.removedOrigins).toHaveLength(1);
      expect(blocked.scan.removedOrigins[0]).toMatch(/:gone\.md$/);

      const preview = await retireRemovedSources(workspace, dbPath(), {
        reason,
        origins: ['live-repo:gone.md'],
        dryRun: true,
        lockWaitSeconds: '1',
      });
      expect(preview.receiptPath).toBeNull();
      expect(preview.receipt.retired[0]?.summariesMarkedStale).toBe(1);
      expect((await maintain(summaryClient().client)).errorCode).toBe(
        'removed_source_requires_retirement',
      );

      const { receipt, receiptPath } = await retireRemovedSources(workspace, dbPath(), {
        reason,
        origins: ['live-repo:gone.md'],
        lockWaitSeconds: '1',
      });
      expect(receipt.dryRun).toBe(false);
      expect(receipt.retired).toHaveLength(1);
      expect(receipt.retired[0]).toMatchObject({
        mountName: 'live-repo',
        relativePath: 'gone.md',
        summariesMarkedStale: 1,
      });
      expect(receipt.traceEventId).not.toBeNull();
      expect(receiptPath).not.toBeNull();
      expect(JSON.parse(readFileSync(receiptPath ?? '', 'utf-8'))).toEqual(receipt);
      expect(statSync(receiptPath ?? '').mode & 0o777).toBe(0o600);
      expect(readFileSync(join(workspace, 'audit', 'log.md'), 'utf-8')).toContain(
        `source.retire | Retired 1 removed mounted source(s) (run ${receipt.runId}): ${reason}`,
      );

      const verify = initDatabase(dbPath());
      expect(verify.ok).toBe(true);
      if (!verify.ok) return;
      try {
        const db = verify.value;
        const trace = db
          .prepare<
            [],
            { n: number }
          >(`SELECT COUNT(*) AS n FROM traces WHERE event_type = 'source.retire'`)
          .get();
        expect(trace?.n).toBe(1);
        const rows = db
          .prepare<[], { metadata: string; stale: number }>(
            `SELECT s.metadata, c.stale FROM sources s JOIN compilations c ON c.source_id = s.id
              WHERE json_extract(s.metadata, '$.maintenance.relativePath') = 'gone.md'`,
          )
          .all();
        expect(rows).toHaveLength(1);
        expect(rows[0]?.stale).toBe(1);
        expect(maintenanceOf(rows[0]?.metadata)).toMatchObject({
          retiredReason: reason,
          retiredRunId: receipt.runId,
        });
        // The live source is untouched.
        const kept = db
          .prepare<[], { stale: number }>(
            `SELECT c.stale FROM sources s JOIN compilations c ON c.source_id = s.id
              WHERE json_extract(s.metadata, '$.maintenance.relativePath') = 'kept.md'`,
          )
          .get();
        expect(kept?.stale).toBe(0);
      } finally {
        closeDatabase(verify.value);
      }

      const quiet = summaryClient();
      const unblocked = await maintain(quiet.client);
      expect(unblocked.status).toBe('verified_noop');
      expect(unblocked.scan.counts.removed).toBe(0);
      expect(unblocked.scan.counts.retired).toBe(1);
      expect(quiet.calls()).toBe(0);

      // The file comes back byte-identical. A scan-only run reports the
      // revival as pending work and leaves the source retired.
      writeFileSync(join(mounted, 'gone.md'), '# Gone\nA durable gone decision.\n', 'utf-8');
      const scanOnly = await runMaintenance(workspace, dbPath(), {
        scanOnly: true,
        lockWaitSeconds: '1',
      });
      expect(scanOnly.status).toBe('failure');
      expect(scanOnly.errorCode).toBe('scan_found_pending_work');
      expect(scanOnly.scan.counts.revived).toBe(1);
      expect(readFileSync(join(workspace, 'audit', 'log.md'), 'utf-8')).not.toContain(
        'source.revive',
      );

      // A normal run revives it with no provider call.
      const back = summaryClient();
      const revived = await maintain(back.client);
      expect(revived.error).toBeNull();
      expect(revived.status).toBe('verified_noop');
      expect(revived.scan.counts.revived).toBe(1);
      expect(back.calls()).toBe(0);
      expect(readFileSync(join(workspace, 'audit', 'log.md'), 'utf-8')).toContain('source.revive');
      const after = initDatabase(dbPath());
      expect(after.ok).toBe(true);
      if (!after.ok) return;
      try {
        const row = after.value
          .prepare<[], { metadata: string }>(
            `SELECT metadata FROM sources
              WHERE json_extract(metadata, '$.maintenance.relativePath') = 'gone.md'
              ORDER BY ingested_at DESC LIMIT 1`,
          )
          .get();
        expect(maintenanceOf(row?.metadata)['retiredAt']).toBeUndefined();
        const stale = after.value
          .prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM compilations WHERE stale = 1')
          .get();
        expect(stale?.n).toBe(0);
      } finally {
        closeDatabase(after.value);
      }
      const settled = await maintain(summaryClient().client);
      expect(settled.status).toBe('verified_noop');
      expect(settled.scan.counts.revived).toBe(0);
      expect(settled.scan.counts.unchanged).toBe(2);
    });

    it('recompiles a retired source that comes back with different content', async () => {
      await retireRemovedSources(workspace, dbPath(), {
        reason,
        allRemoved: true,
        lockWaitSeconds: '1',
      });
      writeFileSync(join(mounted, 'gone.md'), '# Gone\nA revised durable decision.\n', 'utf-8');
      const back = summaryClient();
      const receipt = await maintain(back.client);
      expect(receipt.error).toBeNull();
      expect(receipt.status).toBe('compiled');
      expect(receipt.scan.counts.changed).toBe(1);
      expect(back.calls()).toBe(1);
      const settled = await maintain(summaryClient().client);
      expect(settled.status).toBe('verified_noop');
      expect(settled.scan.counts.retired).toBe(0);
    });

    it('retires every removed origin with --all-removed', async () => {
      const preview = await retireRemovedSources(workspace, dbPath(), {
        reason,
        allRemoved: true,
        dryRun: true,
        lockWaitSeconds: '1',
      });
      expect(preview.receiptPath).toBeNull();
      expect(preview.receipt.dryRun).toBe(true);
      expect(preview.receipt.retired.map((item) => item.relativePath)).toEqual(['gone.md']);
      expect((await maintain(summaryClient().client)).errorCode).toBe(
        'removed_source_requires_retirement',
      );

      const { receipt } = await retireRemovedSources(workspace, dbPath(), {
        reason,
        allRemoved: true,
        lockWaitSeconds: '1',
      });
      expect(receipt.retired.map((item) => item.relativePath)).toEqual(['gone.md']);
      expect((await maintain(summaryClient().client)).status).toBe('verified_noop');
    });

    it('refuses unsafe requests and writes nothing', async () => {
      const attempt = (opts: Parameters<typeof retireRemovedSources>[2]): Promise<unknown> =>
        retireRemovedSources(workspace, dbPath(), { lockWaitSeconds: '1', ...opts });

      await expect(attempt({ origins: ['live-repo:gone.md'] })).rejects.toThrow(/--reason/);
      await expect(
        attempt({ reason: 'too short', origins: ['live-repo:gone.md'] }),
      ).rejects.toThrow(/--reason/);
      await expect(attempt({ reason })).rejects.toThrow(/either --all-removed/);
      await expect(
        attempt({ reason, allRemoved: true, origins: ['live-repo:gone.md'] }),
      ).rejects.toThrow(/either --all-removed/);
      // A live file and a typo refuse the whole request, including the valid origin.
      await expect(
        attempt({ reason, origins: ['live-repo:gone.md', 'live-repo:kept.md'] }),
      ).rejects.toThrow(/live-repo:kept\.md/);
      await expect(attempt({ reason, origins: ['live-repo:gon.md'] })).rejects.toThrow(
        /Not currently reported as removed/,
      );

      // An unwritable audit log refuses before anything is committed.
      chmodSync(join(workspace, 'audit', 'log.md'), 0o400);
      try {
        await expect(attempt({ reason, allRemoved: true })).rejects.toThrow(/EACCES|permission/i);
      } finally {
        chmodSync(join(workspace, 'audit', 'log.md'), 0o600);
      }

      // A missing mount would make every file look removed; never retire then.
      const parked = `${mounted}-parked`;
      renameSync(mounted, parked);
      try {
        await expect(attempt({ reason, allRemoved: true })).rejects.toThrow(/mounts are missing/);
      } finally {
        renameSync(parked, mounted);
      }

      expect(readFileSync(join(workspace, 'audit', 'log.md'), 'utf-8')).not.toContain(
        'source.retire',
      );
      expect((await maintain(summaryClient().client)).errorCode).toBe(
        'removed_source_requires_retirement',
      );
    });
  });

  describe('re-admitting excluded sources', () => {
    const reason = 'Rejected by the 4096-token truncation defect fixed in PR #280';
    // A reasoning model cut off mid-thought: empty content, provider stop reason length.
    const truncatingClient: ClaudeClient = {
      createCompletion: vi.fn(() =>
        Promise.resolve(
          ok({
            content: '',
            inputTokens: 7000,
            outputTokens: 4096,
            model: 'MiniMax-M3',
            stopReason: 'length',
          }),
        ),
      ),
    };

    beforeEach(async () => {
      mkdirSync(join(workspace, 'audit'), { recursive: true });
      writeFileSync(
        join(workspace, 'audit', 'log.md'),
        '# ICO Audit Log\n\n| Timestamp | Operation | Summary |\n|-----------|-----------|---------|\n',
        'utf-8',
      );
      const dbResult = initDatabase(dbPath());
      expect(dbResult.ok).toBe(true);
      if (!dbResult.ok) return;
      try {
        expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      } finally {
        closeDatabase(dbResult.value);
      }
      writeFileSync(join(mounted, 'long.md'), '# Long\nA long design record.\n', 'utf-8');
      const excluded = await maintain(truncatingClient);
      expect(excluded.status).toBe('compiled');
      expect(excluded.progress.governedExcluded).toBe(1);
    });

    it('keeps an excluded source out until re-admitted, then recompiles it once', async () => {
      // Exclusion is sticky: an unchanged file is never selected again.
      const stuck = summaryClient();
      expect((await maintain(stuck.client)).scan.counts.governedExcluded).toBe(1);
      expect(stuck.calls()).toBe(0);

      const preview = await readmitExcludedSources(workspace, dbPath(), {
        reason,
        origins: ['live-repo:long.md'],
        dryRun: true,
        lockWaitSeconds: '1',
      });
      expect(preview.receiptPath).toBeNull();
      expect(preview.receipt.readmitted).toHaveLength(1);
      expect((await maintain(stuck.client)).scan.counts.governedExcluded).toBe(1);
      expect(stuck.calls()).toBe(0);

      const { receipt, receiptPath } = await readmitExcludedSources(workspace, dbPath(), {
        reason,
        origins: ['live-repo:long.md'],
        lockWaitSeconds: '1',
      });
      expect(receipt).toMatchObject({
        kind: 'source-readmission',
        dryRun: false,
        reason,
        readmitted: [
          { mountName: 'live-repo', relativePath: 'long.md', excludedReason: 'compile_validation' },
        ],
      });
      expect(receipt.readmitted[0]?.origin).toMatch(/:long\.md$/);
      expect(receipt.readmitted[0]?.origin).not.toContain('\0');
      expect(receipt.traceEventId).not.toBeNull();
      expect(JSON.parse(readFileSync(receiptPath ?? '', 'utf-8'))).toEqual(receipt);
      expect(statSync(receiptPath ?? '').mode & 0o777).toBe(0o600);
      expect(readFileSync(join(workspace, 'audit', 'log.md'), 'utf-8')).toContain(
        `source.readmit | Re-admitted 1 excluded source(s) (run ${receipt.runId}): ${reason}`,
      );

      const fixed = summaryClient();
      const recompiled = await maintain(fixed.client);
      expect(recompiled.status).toBe('compiled');
      expect(recompiled.progress).toMatchObject({ processed: 1, governedExcluded: 0, failed: 0 });
      expect(fixed.calls()).toBe(1);

      await expect(
        readmitExcludedSources(workspace, dbPath(), {
          reason,
          allExcluded: true,
          lockWaitSeconds: '1',
        }),
      ).rejects.toThrow('No source is currently excluded');
    });

    it('re-excludes a re-admitted source that still fails validation', async () => {
      await readmitExcludedSources(workspace, dbPath(), {
        reason,
        allExcluded: true,
        lockWaitSeconds: '1',
      });
      const again = await maintain(truncatingClient);
      expect(again.progress.governedExcluded).toBe(1);
    });

    it('ignores a stale marker on an older hash once a newer hash compiled', async () => {
      // The excluded row (old hash) keeps its marker; only the newest row counts.
      writeFileSync(join(mounted, 'long.md'), '# Long\nThe design record, rewritten.\n', 'utf-8');
      const edited = await maintain(summaryClient().client);
      expect(edited.progress).toMatchObject({ processed: 1, governedExcluded: 0 });
      await expect(
        readmitExcludedSources(workspace, dbPath(), {
          reason,
          origins: ['live-repo:long.md'],
          lockWaitSeconds: '1',
        }),
      ).rejects.toThrow('Not currently excluded');
      await expect(
        readmitExcludedSources(workspace, dbPath(), {
          reason,
          allExcluded: true,
          lockWaitSeconds: '1',
        }),
      ).rejects.toThrow('No source is currently excluded');
    });

    it('does not re-admit a retired origin', async () => {
      rmSync(join(mounted, 'long.md'));
      await retireRemovedSources(workspace, dbPath(), {
        reason: 'Design record withdrawn from the mount on purpose',
        allRemoved: true,
        lockWaitSeconds: '1',
      });
      await expect(
        readmitExcludedSources(workspace, dbPath(), {
          reason,
          allExcluded: true,
          lockWaitSeconds: '1',
        }),
      ).rejects.toThrow('No source is currently excluded');
    });

    it('refuses the whole request when a named origin is not excluded', async () => {
      writeFileSync(join(mounted, 'fine.md'), '# Fine\nA compiled decision.\n', 'utf-8');
      await maintain(summaryClient().client);
      await expect(
        readmitExcludedSources(workspace, dbPath(), {
          reason,
          origins: ['live-repo:long.md', 'live-repo:fine.md'],
          lockWaitSeconds: '1',
        }),
      ).rejects.toThrow('Not currently excluded, nothing re-admitted: live-repo:fine.md');
      const stuck = summaryClient();
      expect((await maintain(stuck.client)).scan.counts.governedExcluded).toBe(1);
      expect(stuck.calls()).toBe(0);
    });

    it('requires a reason and exactly one selector', async () => {
      await expect(
        readmitExcludedSources(workspace, dbPath(), { reason: 'short', allExcluded: true }),
      ).rejects.toThrow('--reason is required');
      await expect(
        readmitExcludedSources(workspace, dbPath(), {
          reason,
          allExcluded: true,
          origins: ['live-repo:long.md'],
        }),
      ).rejects.toThrow('not both');
      await expect(readmitExcludedSources(workspace, dbPath(), { reason })).rejects.toThrow(
        'not both',
      );
    });
  });

  describe('relocating a mount', () => {
    const reason = 'Read merged main from a dedicated clone, not the shared checkout';
    let moved: string;

    beforeEach(async () => {
      mkdirSync(join(workspace, 'audit'), { recursive: true });
      writeFileSync(
        join(workspace, 'audit', 'log.md'),
        '# ICO Audit Log\n\n| Timestamp | Operation | Summary |\n|-----------|-----------|---------|\n',
        'utf-8',
      );
      const dbResult = initDatabase(dbPath());
      expect(dbResult.ok).toBe(true);
      if (!dbResult.ok) return;
      try {
        expect(registerMount(dbResult.value, 'live-repo', mounted).ok).toBe(true);
      } finally {
        closeDatabase(dbResult.value);
      }
      writeFileSync(join(mounted, 'same.md'), '# Same\nA durable same decision.\n', 'utf-8');
      writeFileSync(join(mounted, 'edited.md'), '# Edited\nA durable old decision.\n', 'utf-8');
      expect((await maintain(summaryClient().client)).status).toBe('compiled');

      // The clean copy has the same file, a newer edit, and one new file.
      moved = join(root, 'clean-main');
      mkdirSync(moved, { recursive: true });
      writeFileSync(join(moved, 'same.md'), '# Same\nA durable same decision.\n', 'utf-8');
      writeFileSync(join(moved, 'edited.md'), '# Edited\nA durable new decision.\n', 'utf-8');
      writeFileSync(join(moved, 'added.md'), '# Added\nA durable added decision.\n', 'utf-8');
    });

    const mountPath = (): string | undefined => {
      const dbResult = initDatabase(dbPath());
      if (!dbResult.ok) throw dbResult.error;
      try {
        return dbResult.value
          .prepare<[], { path: string }>(`SELECT path FROM mounts WHERE name = 'live-repo'`)
          .get()?.path;
      } finally {
        closeDatabase(dbResult.value);
      }
    };

    it('keeps the mount id so unchanged sources stay attached, with a receipt', async () => {
      const preview = await relocateMount(workspace, dbPath(), {
        mount: 'live-repo',
        path: moved,
        reason,
        dryRun: true,
        lockWaitSeconds: '1',
      });
      expect(preview.receiptPath).toBeNull();
      expect(preview.receipt.dryRun).toBe(true);
      expect(preview.receipt.after).toMatchObject({ unchanged: 1, changed: 1, new: 1 });
      expect(preview.receipt.removedOrigins).toEqual([]);
      expect(mountPath()).toBe(mounted);

      const { receipt, receiptPath } = await relocateMount(workspace, dbPath(), {
        mount: 'live-repo',
        path: moved,
        reason,
        lockWaitSeconds: '1',
      });
      expect(mountPath()).toBe(moved);
      expect(receipt).toMatchObject({
        kind: 'mount-relocation',
        mountName: 'live-repo',
        fromPath: mounted,
        toPath: moved,
        dryRun: false,
      });
      expect(receipt.before).toMatchObject({ unchanged: 2, changed: 0, new: 0 });
      expect(receipt.traceEventId).not.toBeNull();
      expect(JSON.parse(readFileSync(receiptPath ?? '', 'utf-8'))).toEqual(receipt);
      expect(statSync(receiptPath ?? '').mode & 0o777).toBe(0o600);
      expect(receiptPath).toContain(join('.ico', 'maintenance', 'relocations'));
      expect(readFileSync(join(workspace, 'audit', 'log.md'), 'utf-8')).toContain(
        `mount.relocate | Relocated mount "live-repo" from ${mounted} to ${moved}`,
      );

      // Only the edited and the added file reach the provider.
      const next = summaryClient();
      const compiled = await maintain(next.client);
      expect(compiled.error).toBeNull();
      expect(compiled.scan.counts).toMatchObject({ unchanged: 1, changed: 1, new: 1, removed: 0 });
      expect(next.calls()).toBe(2);
      expect((await maintain(summaryClient().client)).status).toBe('verified_noop');
    });

    it('refuses a move that would orphan tracked sources unless told to allow it', async () => {
      rmSync(join(moved, 'same.md'));
      await expect(
        relocateMount(workspace, dbPath(), {
          mount: 'live-repo',
          path: moved,
          reason,
          lockWaitSeconds: '1',
        }),
      ).rejects.toThrow(
        /would make 1 tracked source\(s\) look removed .*:same\.md.*nothing changed/,
      );
      expect(mountPath()).toBe(mounted);
      expect(readFileSync(join(workspace, 'audit', 'log.md'), 'utf-8')).not.toContain(
        'mount.relocate',
      );

      const { receipt } = await relocateMount(workspace, dbPath(), {
        mount: 'live-repo',
        path: moved,
        reason,
        allowRemoved: true,
        lockWaitSeconds: '1',
      });
      expect(receipt.removedOrigins).toHaveLength(1);
      expect(receipt.removedOrigins[0]).toMatch(/:same\.md$/);
      expect(mountPath()).toBe(moved);
      expect((await maintain(summaryClient().client)).errorCode).toBe(
        'removed_source_requires_retirement',
      );
    });

    it('refuses bad requests without touching the mount', async () => {
      const unreasoned = { mount: 'live-repo', path: moved, lockWaitSeconds: '1' };
      const base = { ...unreasoned, reason };
      await expect(relocateMount(workspace, dbPath(), unreasoned)).rejects.toThrow(
        /--reason is required/,
      );
      await expect(
        relocateMount(workspace, dbPath(), { ...base, reason: 'moved' }),
      ).rejects.toThrow(/--reason is required/);
      await expect(relocateMount(workspace, dbPath(), { ...base, mount: 'nope' })).rejects.toThrow(
        /No mount found with name or id "nope"/,
      );
      await expect(
        relocateMount(workspace, dbPath(), { ...base, path: join(root, 'missing') }),
      ).rejects.toThrow(/Not an existing directory/);
      await expect(relocateMount(workspace, dbPath(), { ...base, path: mounted })).rejects.toThrow(
        /already reads from/,
      );

      const other = join(root, 'other');
      mkdirSync(other);
      const dbResult = initDatabase(dbPath());
      if (!dbResult.ok) throw dbResult.error;
      try {
        expect(registerMount(dbResult.value, 'other-repo', other).ok).toBe(true);
      } finally {
        closeDatabase(dbResult.value);
      }
      await expect(relocateMount(workspace, dbPath(), { ...base, path: other })).rejects.toThrow(
        /Mount "other-repo" already reads from/,
      );

      chmodSync(join(workspace, 'audit', 'log.md'), 0o400);
      try {
        await expect(relocateMount(workspace, dbPath(), base)).rejects.toThrow(
          /EACCES|permission/i,
        );
      } finally {
        chmodSync(join(workspace, 'audit', 'log.md'), 0o600);
      }
      expect(mountPath()).toBe(mounted);
    });
  });
});
