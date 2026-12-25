/**
 * Tests for the spool emitter (spool.ts).
 *
 * Each test creates a fresh temporary workspace via `initWorkspace` plus an
 * in-memory SQLite database. The workspace is seeded with compiled wiki
 * pages in the conventional subdirectories so the emitter has real input to
 * walk.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ICO_AUTHOR, SPOOL_CONTENT_MAX_BYTES, SpoolMemoryCandidateSchema } from '@ico/types';

import { reconcileWorkspace } from './reconcile.js';
import { dryRunSpool, emitSpool, SpoolError } from './spool.js';
import type { Database } from './state.js';
import { closeDatabase, initDatabase } from './state.js';
import { readTraces } from './traces.js';
import { initWorkspace } from './workspace.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

let workspacePath: string;
let db: Database;

function writeFile(absPath: string, content: string): void {
  mkdirSync(resolve(absPath, '..'), { recursive: true });
  writeFileSync(absPath, content, 'utf-8');
}

function seedWikiPage(
  type: 'source-summary' | 'concept' | 'topic' | 'entity' | 'contradiction' | 'open-question',
  subdir: string,
  filename: string,
  title: string,
  body: string,
  extraFrontmatter: readonly string[] = [],
): void {
  const fm = [
    '---',
    `type: ${type}`,
    `title: ${title}`,
    'id: 00000000-0000-4000-8000-000000000000',
    'compiled_at: 2026-05-23T00:00:00.000Z',
    'model: claude-sonnet-4-6',
    ...extraFrontmatter,
    '---',
  ].join('\n');
  writeFile(join(workspacePath, 'wiki', subdir, filename), `${fm}\n\n${body}\n`);
}

beforeEach(() => {
  const tmp = mkdtempSync(join(tmpdir(), 'ico-spool-test-'));
  const initResult = initWorkspace('workspace', tmp);
  if (!initResult.ok) {
    throw initResult.error;
  }
  workspacePath = initResult.value.root;
  // initDatabase returns Result<Database, Error> — must unwrap. Use the
  // file-backed DB from the freshly-init'd workspace so migrations apply
  // exactly once.
  const dbResult = initDatabase(join(workspacePath, '.ico', 'state.db'));
  if (!dbResult.ok) {
    throw dbResult.error;
  }
  db = dbResult.value;
});

afterEach(() => {
  closeDatabase(db);
  if (existsSync(workspacePath)) {
    rmSync(resolve(workspacePath, '..'), { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('emitSpool', () => {
  it('refuses to emit when tenantId is absent or empty', () => {
    const r1 = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: '' });
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.error).toBeInstanceOf(SpoolError);
      expect((r1.error as SpoolError).code).toBe('NO_TENANT_ID');
    }
    // Defensive: even non-string sneaks through type checks
    const r2 = emitSpool(db, workspacePath, {
      scope: 'wiki',
      // @ts-expect-error — deliberately bad
      tenantId: undefined,
    });
    expect(r2.ok).toBe(false);
  });

  it('stamps source=bulk_import + trust=untrusted on a --bulk emit (5bm.8)', () => {
    seedWikiPage('source-summary', 'sources', 'a.md', 'A', 'A body about queue backpressure.');
    seedWikiPage('concept', 'concepts', 'b.md', 'B', 'A concept body about retries.');

    // Default emit stays import/medium.
    const normal = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(normal.ok).toBe(true);
    if (!normal.ok) return;
    for (const line of readFileSync(normal.value.spoolFile, 'utf-8').trim().split('\n')) {
      const c = SpoolMemoryCandidateSchema.parse(JSON.parse(line));
      expect(c.source).toBe('import');
      expect(c.trustLevel).toBe('medium');
    }

    // --bulk emit stamps the distinct low-trust source so INTKB's policy can gate it.
    const bulk = emitSpool(db, workspacePath, {
      scope: 'wiki',
      tenantId: 'ico-test',
      bulkImport: true,
    });
    expect(bulk.ok).toBe(true);
    if (!bulk.ok) return;
    const bulkLines = readFileSync(bulk.value.spoolFile, 'utf-8').trim().split('\n');
    expect(bulkLines.length).toBe(2);
    for (const line of bulkLines) {
      const c = SpoolMemoryCandidateSchema.parse(JSON.parse(line));
      expect(c.source).toBe('bulk_import');
      expect(c.trustLevel).toBe('untrusted');
    }
    const bulkManifest = JSON.parse(readFileSync(bulk.value.manifestFile, 'utf-8')) as {
      candidateIds: string[];
      batchReceipt: Record<string, unknown>;
    };
    expect(bulkManifest.batchReceipt).toMatchObject({
      tenantId: 'ico-test',
      scope: 'wiki',
      source: 'bulk_import',
      trustLevel: 'untrusted',
      candidateCount: 2,
      maxCandidates: 5000,
    });
    expect(bulkManifest.batchReceipt['batchId']).toEqual(expect.any(String));
    expect(bulkManifest.batchReceipt['candidateCount']).toBe(bulkManifest.candidateIds.length);
  });

  it('derives a conservative trust floor and flags deterministic quality risks', () => {
    const adequateBody =
      'This compiled page contains enough grounded words to avoid the thin-content quality signal.';
    seedWikiPage('concept', 'concepts', 'truncated.md', 'Truncated page', adequateBody, [
      'truncated: true',
    ]);
    seedWikiPage('concept', 'concepts', 'repaired.md', 'Repaired page', adequateBody, [
      'fence_repaired: true',
    ]);
    seedWikiPage('concept', 'concepts', 'thin.md', 'Thin page', 'brief');
    writeFile(
      join(workspacePath, 'wiki', 'concepts', 'missing-provenance.md'),
      ['---', 'type: concept', 'title: Missing provenance', '---', '', adequateBody].join('\n'),
    );

    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.emittedCount).toBe(4);

    const candidates = readFileSync(r.value.spoolFile, 'utf-8')
      .trim()
      .split('\n')
      .map((line) => SpoolMemoryCandidateSchema.parse(JSON.parse(line)));
    const byPath = new Map(
      candidates.map((candidate) => [candidate.metadata.filePaths[0], candidate]),
    );
    expect(byPath.get('wiki/concepts/truncated.md')?.prePolicyFlags.lowConfidence).toBe(true);
    expect(byPath.get('wiki/concepts/repaired.md')?.prePolicyFlags.lowConfidence).toBe(true);
    expect(byPath.get('wiki/concepts/thin.md')?.prePolicyFlags.lowConfidence).toBe(true);
    expect(byPath.get('wiki/concepts/missing-provenance.md')?.trustLevel).toBe('low');

    const manifest = JSON.parse(readFileSync(r.value.manifestFile, 'utf-8')) as {
      batchReceipt: { trustLevel: string };
    };
    expect(manifest.batchReceipt.trustLevel).toBe('low');
  });

  it('marks all candidates sharing a normalized title as duplicate suspects', () => {
    const body =
      'This page contains enough grounded words to remain above the thin-content threshold.';
    seedWikiPage('concept', 'concepts', 'a.md', 'Queue Backpressure', body);
    seedWikiPage('topic', 'topics', 'b.md', 'queue-backpressure', body);

    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const candidates = readFileSync(r.value.spoolFile, 'utf-8')
      .trim()
      .split('\n')
      .map((line) => SpoolMemoryCandidateSchema.parse(JSON.parse(line)));
    expect(candidates).toHaveLength(2);
    expect(candidates.every((candidate) => candidate.prePolicyFlags.duplicateSuspect)).toBe(true);
  });

  it('does not call a page a duplicate of one that can never be emitted', () => {
    const body =
      'This page contains enough grounded words to remain above the thin-content threshold.';
    seedWikiPage('concept', 'concepts', 'a.md', 'Queue Backpressure', body);
    writeFile(
      join(workspacePath, 'wiki', 'topics', 'untyped.md'),
      `---\ntitle: Queue Backpressure\n---\n\n${body}\n`,
    );
    seedWikiPage('topic', 'topics', 'empty.md', 'Queue Backpressure', '');

    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.skipped.map((s) => s.code).sort()).toEqual(['EMPTY_CONTENT', 'MISSING_TYPE']);
    const only = SpoolMemoryCandidateSchema.parse(
      JSON.parse(readFileSync(r.value.spoolFile, 'utf-8').trim()),
    );
    expect(only.prePolicyFlags.duplicateSuspect).toBe(false);
  });

  it('still flags a new page whose twin was emitted by an earlier run', () => {
    const body =
      'This page contains enough grounded words to remain above the thin-content threshold.';
    seedWikiPage('concept', 'concepts', 'a.md', 'Queue Backpressure', body);
    expect(emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' }).ok).toBe(true);
    seedWikiPage('topic', 'topics', 'b.md', 'queue-backpressure', body);
    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const only = SpoolMemoryCandidateSchema.parse(
      JSON.parse(readFileSync(r.value.spoolFile, 'utf-8').trim()),
    );
    expect(only.prePolicyFlags.duplicateSuspect).toBe(true);
  });

  it('types an older promoted page, which has no type of its own, by its directory', () => {
    const page = (extra: string) =>
      `---\ntitle: Old promotion\n${extra}---\n\nA promoted report body.\n`;
    writeFile(
      join(workspacePath, 'wiki', 'topics', 'old.md'),
      page('promoted_from: outputs/reports/old.md\n'),
    );
    writeFile(join(workspacePath, 'wiki', 'topics', 'handmade.md'), page(''));
    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.skipped.map((s) => [s.path, s.code])).toEqual([
      ['wiki/topics/handmade.md', 'MISSING_TYPE'],
    ]);
    const only = SpoolMemoryCandidateSchema.parse(
      JSON.parse(readFileSync(r.value.spoolFile, 'utf-8').trim()),
    );
    expect(only.category).toBe('architecture');
  });

  it('skips strongly identified license, contributing, and conduct boilerplate', () => {
    writeFile(
      join(workspacePath, 'wiki', 'sources', 'LICENSE.md'),
      [
        '---',
        'type: source-summary',
        'title: LICENSE',
        'compiled_at: 2026-05-23T00:00:00.000Z',
        'model: claude-sonnet-4-6',
        '---',
        '',
        'MIT License. Permission is hereby granted to use, copy, modify, and distribute this work.',
      ].join('\n'),
    );
    writeFile(
      join(workspacePath, 'wiki', 'sources', 'CONTRIBUTING.md'),
      [
        '---',
        'type: source-summary',
        'title: Contributing',
        'compiled_at: 2026-05-23T00:00:00.000Z',
        'model: claude-sonnet-4-6',
        '---',
        '',
        'How to contribute: use the development setup, file a bug report, and open a pull request.',
      ].join('\n'),
    );
    writeFile(
      join(workspacePath, 'wiki', 'sources', 'CODE_OF_CONDUCT.md'),
      [
        '---',
        'type: source-summary',
        'title: Code of Conduct',
        'compiled_at: 2026-05-23T00:00:00.000Z',
        'model: claude-sonnet-4-6',
        '---',
        '',
        'Expected behavior is to be respectful; unacceptable behavior is handled through enforcement.',
      ].join('\n'),
    );

    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.emittedCount).toBe(0);
    expect(r.value.skipped.map((skip) => skip.code).sort()).toEqual([
      'BOILERPLATE_SKIPPED',
      'BOILERPLATE_SKIPPED',
      'BOILERPLATE_SKIPPED',
    ]);

    const preview = dryRunSpool(workspacePath, { scope: 'wiki', tenantId: 'ico-test' }, db);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.value.wouldEmit).toHaveLength(0);
    expect(preview.value.skipped.map((skip) => skip.code).sort()).toEqual([
      'BOILERPLATE_SKIPPED',
      'BOILERPLATE_SKIPPED',
      'BOILERPLATE_SKIPPED',
    ]);
  });

  it('emits one candidate per compiled wiki page and writes manifest sidecar', () => {
    seedWikiPage(
      'source-summary',
      'sources',
      'attention.md',
      'Attention paper',
      'A source summary body.',
    );
    seedWikiPage('concept', 'concepts', 'self-attention.md', 'Self-attention', 'A concept body.');

    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.emittedCount).toBe(2);
    expect(r.value.skipped.length).toBe(0);
    expect(existsSync(r.value.spoolFile)).toBe(true);
    expect(existsSync(r.value.manifestFile)).toBe(true);

    // Each line is a valid SpoolMemoryCandidate.
    const lines = readFileSync(r.value.spoolFile, 'utf-8').trim().split('\n');
    expect(lines.length).toBe(2);
    for (const line of lines) {
      const parsed = SpoolMemoryCandidateSchema.safeParse(JSON.parse(line));
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.author).toEqual(ICO_AUTHOR);
        expect(parsed.data.tenantId).toBe('ico-test');
        expect(parsed.data.schemaVersion).toBe('1');
        expect(parsed.data.status).toBe('inbox');
        expect(parsed.data.source).toBe('import');
        expect(parsed.data.capturedAt).toMatch(/Z$/); // Zod 4 datetime constraint
      }
    }

    // Manifest carries the SHA-256 + count + emit timestamp.
    const manifest = JSON.parse(readFileSync(r.value.manifestFile, 'utf-8')) as {
      schemaVersion: string;
      emittedCount: number;
      spoolFileSha256: string;
      spoolFileBytes: number;
      emittedAt: string;
      candidateIds: string[];
      batchReceipt: {
        batchId: string;
        tenantId: string;
        scope: string;
        source: string;
        trustLevel: string;
        candidateCount: number;
        maxCandidates: number;
      };
    };
    expect(manifest.schemaVersion).toBe('1');
    expect(manifest.emittedCount).toBe(2);
    expect(manifest.spoolFileSha256).toBe(r.value.spoolFileSha256);
    expect(manifest.spoolFileBytes).toBe(r.value.spoolFileBytes);
    expect(manifest.candidateIds.length).toBe(2);
    expect(typeof manifest.batchReceipt.batchId).toBe('string');
    expect(manifest.batchReceipt).toMatchObject({
      tenantId: 'ico-test',
      scope: 'wiki',
      source: 'import',
      trustLevel: 'medium',
      candidateCount: 2,
      maxCandidates: 5000,
    });
    expect(manifest.batchReceipt.candidateCount).toBe(manifest.candidateIds.length);
    expect(manifest.candidateIds).toEqual(
      lines.map((line) => (JSON.parse(line) as { id: string }).id),
    );

    // SHA-256 in manifest matches recomputed SHA-256 of the file body.
    const raw = readFileSync(r.value.spoolFile, 'utf-8');
    const recomputed = createHash('sha256').update(raw, 'utf-8').digest('hex');
    expect(manifest.spoolFileSha256).toBe(recomputed);
  });

  it('emits deterministic UUID v5 IDs — same content → same ID across runs', () => {
    seedWikiPage('topic', 'topics', 'transformers.md', 'Transformers', 'A topic body.');
    const r1 = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    const id1 = (
      JSON.parse(readFileSync(r1.value.spoolFile, 'utf-8').trim().split('\n')[0]!) as { id: string }
    ).id;

    // Second default emit on unchanged page is an incremental no-op.
    const r2 = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.value.emittedCount).toBe(0);
    expect(r2.value.skipped[0]?.code).toBe('ALREADY_EMITTED');

    // Explicit full rebuild still emits the same deterministic candidate ID.
    const r2full = emitSpool(db, workspacePath, {
      scope: 'wiki',
      tenantId: 'ico-test',
      full: true,
    });
    expect(r2full.ok).toBe(true);
    if (!r2full.ok) return;
    const id2 = (
      JSON.parse(readFileSync(r2full.value.spoolFile, 'utf-8').trim().split('\n')[0]!) as {
        id: string;
      }
    ).id;
    expect(id2).toBe(id1);

    // Changing the body → different candidate ID.
    writeFile(
      join(workspacePath, 'wiki', 'topics', 'transformers.md'),
      [
        '---',
        'type: topic',
        'title: Transformers',
        'id: 00000000-0000-4000-8000-000000000000',
        'compiled_at: 2026-05-23T00:00:00.000Z',
        'model: claude-sonnet-4-6',
        '---',
        '',
        'A DIFFERENT body.',
        '',
      ].join('\n'),
    );
    const r3 = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    const id3 = (
      JSON.parse(readFileSync(r3.value.spoolFile, 'utf-8').trim().split('\n')[0]!) as { id: string }
    ).id;
    expect(id3).not.toBe(id1);
  });

  it('rejects candidates whose content body exceeds the 64 KB cap (does NOT truncate)', () => {
    const oversize = 'x'.repeat(SPOOL_CONTENT_MAX_BYTES + 1);
    seedWikiPage('topic', 'topics', 'big.md', 'Big', oversize);

    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.emittedCount).toBe(0);
    expect(r.value.skipped.length).toBe(1);
    expect(r.value.skipped[0]!.code).toBe('CONTENT_TOO_LARGE');
    expect(r.value.skipped[0]!.path).toBe('wiki/topics/big.md');
  });

  it('fails closed when an emission would exceed the per-run candidate ceiling', () => {
    seedWikiPage('topic', 'topics', 'a.md', 'A', 'body a');
    seedWikiPage('topic', 'topics', 'b.md', 'B', 'body b');

    const r = emitSpool(db, workspacePath, {
      scope: 'wiki',
      tenantId: 'ico-test',
      maxCandidates: 1,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBeInstanceOf(SpoolError);
    expect((r.error as SpoolError).code).toBe('EMIT_LIMIT_EXCEEDED');
    const traces = readTraces(db);
    expect(traces.ok).toBe(true);
    if (!traces.ok) return;
    expect(traces.value.some((t) => t.event_type === 'spool.emit.refused')).toBe(true);
  });

  it('makes a database-backed dry-run agree with the incremental live decision', () => {
    seedWikiPage('topic', 'topics', 't.md', 'T', 'body');
    const emitted = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(emitted.ok).toBe(true);

    const preview = dryRunSpool(workspacePath, { scope: 'wiki', tenantId: 'ico-test' }, db);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.value.wouldEmit).toHaveLength(0);
    expect(preview.value.skipped[0]?.code).toBe('ALREADY_EMITTED');
  });

  it('skips semantic-index pages with a SEMANTIC_INDEX_SKIPPED reason', () => {
    // Place a semantic-index page in the wiki root index location.
    writeFile(
      join(workspacePath, 'wiki', 'topics', 'index-fake.md'),
      ['---', 'type: semantic-index', 'title: Fake index', '---', '', 'index body'].join('\n'),
    );
    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.emittedCount).toBe(0);
    expect(r.value.skipped.find((s) => s.code === 'SEMANTIC_INDEX_SKIPPED')).toBeDefined();
  });

  it('emits both spool.emit.start and spool.emit.complete trace events', () => {
    seedWikiPage('concept', 'concepts', 'foo.md', 'Foo', 'foo body');
    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    const tracesResult = readTraces(db);
    expect(tracesResult.ok).toBe(true);
    if (!tracesResult.ok) return;
    const eventTypes = tracesResult.value.map((t) => t.event_type);
    expect(eventTypes).toContain('spool.emit.start');
    expect(eventTypes).toContain('spool.emit.complete');
  });

  it('maps each compiled page type to the documented INTKB category', () => {
    seedWikiPage('source-summary', 'sources', 'a.md', 'a', 'body a');
    seedWikiPage('concept', 'concepts', 'b.md', 'b', 'body b');
    seedWikiPage('topic', 'topics', 'c.md', 'c', 'body c');
    seedWikiPage('entity', 'entities', 'd.md', 'd', 'body d');
    seedWikiPage('contradiction', 'contradictions', 'e.md', 'e', 'body e');
    seedWikiPage('open-question', 'open-questions', 'f.md', 'f', 'body f');

    const r = emitSpool(db, workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.emittedCount).toBe(6);

    const cats: Record<string, string> = {};
    for (const line of readFileSync(r.value.spoolFile, 'utf-8').trim().split('\n')) {
      const c = JSON.parse(line) as { category: string; metadata: { filePaths: string[] } };
      cats[c.metadata.filePaths[0]!] = c.category;
    }
    expect(cats['wiki/sources/a.md']).toBe('reference');
    expect(cats['wiki/concepts/b.md']).toBe('pattern');
    expect(cats['wiki/topics/c.md']).toBe('architecture');
    expect(cats['wiki/entities/d.md']).toBe('reference');
    expect(cats['wiki/contradictions/e.md']).toBe('troubleshooting');
    expect(cats['wiki/open-questions/f.md']).toBe('reference');
  });
});

describe('dryRunSpool', () => {
  it('returns wouldEmit + skipped without writing to disk', () => {
    seedWikiPage('topic', 'topics', 't.md', 't', 'body');
    const r = dryRunSpool(workspacePath, { scope: 'wiki', tenantId: 'ico-test' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.wouldEmit.length).toBe(1);
    expect(r.value.wouldEmit[0]!.contentBytes).toBeGreaterThan(0);
    // Critical: no file in the spool dir.
    expect(existsSync(join(workspacePath, 'spool'))).toBe(false);
  });

  it('previews the same candidates a live run emits after its reconcile', () => {
    // No receipt exists for this page, so the live run quarantines it first.
    seedWikiPage('concept', 'concepts', 'a.md', 'A', 'Body without a receipt.');
    const opts = { scope: 'wiki', tenantId: 'ico-test' } as const;

    const preview = reconcileWorkspace(db, workspacePath, { dryRun: true });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const excluded = new Set(preview.value.quarantined.map((q) => q.path));
    const dry = dryRunSpool(workspacePath, { ...opts, excludePaths: excluded }, db);

    expect(reconcileWorkspace(db, workspacePath).ok).toBe(true);
    const live = emitSpool(db, workspacePath, opts);
    expect(dry.ok && live.ok).toBe(true);
    if (!dry.ok || !live.ok) return;
    expect(dry.value.wouldEmit).toHaveLength(live.value.emittedCount);
    expect(live.value.emittedCount).toBe(0);
  });

  it('refuses dry-run without tenantId', () => {
    const r = dryRunSpool(workspacePath, { scope: 'wiki', tenantId: '' });
    expect(r.ok).toBe(false);
  });
});
