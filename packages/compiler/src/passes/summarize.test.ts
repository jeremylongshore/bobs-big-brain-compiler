/**
 * Tests for the summarize compilation pass.
 *
 * Each test case uses:
 * - A real temporary workspace (via `initWorkspace`) so filesystem assertions
 *   work against actual directories.
 * - A real on-disk SQLite database (via `initDatabase`) so SQL reads verify
 *   the compilation record was persisted.
 * - A mocked `ClaudeClient` so no network calls are made.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  closeDatabase,
  type Database,
  getDerivations,
  initDatabase,
  initWorkspace,
  readTraces,
  verifyAuditChain,
  writeTrace,
} from '@ico/kernel';
import { ok, type TraceEnvelope, TraceEnvelopeSchema } from '@ico/types';

import type { ClaudeClient } from '../api/claude-client.js';
import { CompileSkipError } from './output-filter.js';
import { summarizeSource } from './summarize.js';

/** Inspect authoritative JSONL envelopes, independently of the SQLite index. */
function traceEnvelopes(workspacePath: string): TraceEnvelope[] {
  const directory = join(workspacePath, 'audit', 'traces');
  return readdirSync(directory)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name))
    .sort()
    .flatMap((name) => readFileSync(join(directory, name), 'utf8').split('\n').filter(Boolean))
    .map((line) => TraceEnvelopeSchema.parse(JSON.parse(line)));
}

function expectedPromptHash(system: string, user: string): string {
  return createHash('sha256')
    .update(JSON.stringify(['ico-prompt-v1', system, user]), 'utf8')
    .digest('hex');
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SOURCE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SOURCE_PATH = 'raw/notes/my-research-paper.md';
const CONTENT_HASH = 'abc123def456abc123def456abc123def456abc123def456abc123def456abc1';

const MOCK_FRONTMATTER = `---
type: source-summary
id: ffffffff-eeee-4ddd-8ccc-bbbbbbbbbbbb
title: My Research Paper
source_id: ${SOURCE_ID}
source_path: ${SOURCE_PATH}
compiled_at: 2026-04-06T00:00:00.000Z
model: claude-sonnet-4-6
content_hash: ${CONTENT_HASH}
---`;

const MOCK_BODY = `
## Summary

This paper investigates knowledge compilation.

## Key Claims

1. Compilation improves knowledge retrieval.
2. Semantic structure enables better reasoning.

## Methods

The authors used controlled experiments with human evaluators.

## Conclusions

Structured knowledge bases outperform flat text indexes.
`;

const MOCK_API_RESPONSE = `${MOCK_FRONTMATTER}${MOCK_BODY}`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Builds a mock ClaudeClient that always returns a successful completion
 * with the given response text.
 */
function mockClient(response: string): ClaudeClient {
  return {
    createCompletion: vi.fn().mockResolvedValue(
      ok({
        content: response,
        inputTokens: 500,
        outputTokens: 200,
        model: 'claude-sonnet-4-6',
        stopReason: 'end_turn',
      }),
    ),
  };
}

/**
 * Builds a mock ClaudeClient that always returns an error.
 */
function mockClientError(message: string): ClaudeClient {
  return {
    createCompletion: vi.fn().mockResolvedValue({
      ok: false,
      error: new Error(message),
    }),
  };
}

interface TestEnv {
  wsRoot: string;
  dbPath: string;
  db: Database;
}

/**
 * Inserts a minimal source row so FK constraints on `compilations` are satisfied.
 */
function insertSource(db: Database, id: string, path: string): void {
  db.prepare(`INSERT INTO sources (id, path, type, ingested_at, hash) VALUES (?, ?, ?, ?, ?)`).run(
    id,
    path,
    'markdown',
    new Date().toISOString(),
    CONTENT_HASH,
  );
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('summarizeSource', () => {
  let env: TestEnv;
  let base: string;

  beforeEach(() => {
    // Capture the tmpdir base so we can remove it after each test.
    base = mkdtempSync(join(tmpdir(), 'ico-summarize-base-'));
    const wsResult = initWorkspace('ws', base);
    if (!wsResult.ok) throw new Error(`initWorkspace failed: ${wsResult.error.message}`);
    const { root: wsRoot, dbPath } = wsResult.value;
    const dbResult = initDatabase(dbPath);
    if (!dbResult.ok) throw new Error(`initDatabase failed: ${dbResult.error.message}`);
    env = { wsRoot, dbPath, db: dbResult.value };
    insertSource(env.db, SOURCE_ID, SOURCE_PATH);
  });

  afterEach(() => {
    closeDatabase(env.db);
    rmSync(base, { recursive: true, force: true });
  });

  it('stamps the caller source identity instead of a model-supplied different source ID', async () => {
    const response = MOCK_API_RESPONSE.replace(
      `source_id: ${SOURCE_ID}`,
      'source_id: bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
    );
    const first = await summarizeSource(
      mockClient(response),
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Raw source text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) throw first.error;
    expect(readFileSync(join(env.wsRoot, first.value.outputPath), 'utf8')).toContain(
      `source_id: ${SOURCE_ID}`,
    );
    const second = await summarizeSource(
      mockClient(response),
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Updated raw source text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) throw second.error;
    expect(second.value.outputPath).toBe(first.value.outputPath);
  });

  it('preserves same-basename source outputs and keeps each logical source path stable on recompile', async () => {
    const secondId = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    const secondPath = 'raw/archive/my-research-paper.md';
    insertSource(env.db, secondId, secondPath);
    const firstBody = MOCK_API_RESPONSE + '\nFirst source body sentinel.\n';
    const secondBody =
      MOCK_API_RESPONSE.replace(`source_id: ${SOURCE_ID}`, `source_id: ${secondId}`).replace(
        `source_path: ${SOURCE_PATH}`,
        `source_path: ${secondPath}`,
      ) + '\nSecond source body sentinel.\n';
    const first = await summarizeSource(
      mockClient(firstBody),
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'First independent raw source.',
      SOURCE_PATH,
      CONTENT_HASH,
    );
    const second = await summarizeSource(
      mockClient(secondBody),
      env.db,
      env.wsRoot,
      secondId,
      'Second independent raw source.',
      secondPath,
      CONTENT_HASH,
    );
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok) throw first.error;
    if (!second.ok) throw second.error;
    expect(second.value.outputPath).not.toBe(first.value.outputPath);
    expect(readFileSync(join(env.wsRoot, first.value.outputPath), 'utf8')).toContain(
      'First source body sentinel.',
    );
    expect(readFileSync(join(env.wsRoot, second.value.outputPath), 'utf8')).toContain(
      'Second source body sentinel.',
    );
    const records = env.db
      .prepare<
        [],
        { id: string; source_id: string; output_path: string }
      >('SELECT id, source_id, output_path FROM compilations ORDER BY source_id')
      .all();
    expect(records).toHaveLength(2);
    expect(new Set(records.map((row) => row.output_path)).size).toBe(2);
    expect(new Set(records.map((row) => row.source_id))).toEqual(new Set([SOURCE_ID, secondId]));
    const revised = await summarizeSource(
      mockClient(
        firstBody.replace('First source body sentinel.', 'Revised first source body sentinel.'),
      ),
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Edited first raw source.',
      SOURCE_PATH,
      'b'.repeat(64),
    );
    expect(revised.ok).toBe(true);
    if (!revised.ok) throw revised.error;
    expect(revised.value.outputPath).toBe(first.value.outputPath);
    expect(readFileSync(join(env.wsRoot, first.value.outputPath), 'utf8')).toContain(
      'Revised first source body sentinel.',
    );
    expect(readFileSync(join(env.wsRoot, second.value.outputPath), 'utf8')).toContain(
      'Second source body sentinel.',
    );
    expect(
      env.db
        .prepare('SELECT id, source_id, output_path FROM compilations ORDER BY source_id')
        .all(),
    ).toEqual(records);
  });

  it('chains both retry prompts and models, and detects editing provenance before a successor', async () => {
    const complete = vi
      .fn<ClaudeClient['createCompletion']>()
      .mockResolvedValueOnce(
        ok({
          content: 'I cannot summarize this document.',
          inputTokens: 1,
          outputTokens: 2,
          model: 'retry-first',
          stopReason: 'end_turn',
        }),
      )
      .mockResolvedValueOnce(
        ok({
          content: MOCK_API_RESPONSE,
          inputTokens: 3,
          outputTokens: 4,
          model: 'retry-second',
          stopReason: 'end_turn',
        }),
      );
    const result = await summarizeSource(
      { createCompletion: complete },
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'private-prompt-only-sentinel',
      SOURCE_PATH,
      CONTENT_HASH,
    );
    expect(result.ok).toBe(true);
    const trace = traceEnvelopes(env.wsRoot).find(
      (entry) => entry.event_type === 'compile.summarize',
    );
    expect(trace?.payload['modelCalls']).toEqual(
      complete.mock.calls.map(([system, user], attempt) => ({
        phase: 'summarize',
        attempt,
        responseModel: attempt === 0 ? 'retry-first' : 'retry-second',
        promptHashVersion: 'ico-prompt-v1',
        promptHash: expectedPromptHash(system, user),
      })),
    );
    expect(complete.mock.calls[0]?.[1]).not.toBe(complete.mock.calls[1]?.[1]);
    expect(JSON.stringify(trace?.payload)).not.toContain('private-prompt-only-sentinel');
    expect(writeTrace(env.db, env.wsRoot, 'test.successor', { after: 'compile' }).ok).toBe(true);
    const before = verifyAuditChain(env.wsRoot);
    expect(before.ok && before.value.breaks).toEqual([]);
    if (!trace) throw new Error('Missing compile trace');
    const file = join(env.wsRoot, 'audit', 'traces', trace.timestamp.slice(0, 10) + '.jsonl');
    const lines = readFileSync(file, 'utf8').split('\n');
    const index = lines.findIndex((line) => line.includes(trace.event_id));
    const edited = JSON.parse(lines[index]!) as {
      payload: { modelCalls: { responseModel: string }[] };
    };
    edited.payload.modelCalls[0]!.responseModel = 'edited-model';
    lines[index] = JSON.stringify(edited);
    writeFileSync(file, lines.join('\n'));
    const after = verifyAuditChain(env.wsRoot);
    expect(after.ok && after.value.breaks.length).toBeGreaterThan(0);
  });

  // -------------------------------------------------------------------------
  // 1. File is created in wiki/sources/
  // -------------------------------------------------------------------------

  it('accepts a page whose frontmatter values are YAML-quoted (MiniMax-M3 shape)', async () => {
    // Regression for quoted model frontmatter (MiniMax-M3 shape): the line-scanning
    // parser kept the quote characters and rejected the page as SCHEMA_INVALID. Run
    // evidence is cited in PR #279.
    const quoted = MOCK_FRONTMATTER.split('\n')
      .map((line) => line.replace(/^(\w+): (.+)$/, '$1: "$2"'))
      .join('\n');
    expect(quoted).toContain('type: "source-summary"');
    const complete = vi.fn<ClaudeClient['createCompletion']>().mockResolvedValue({
      ok: true,
      value: {
        content: `${quoted}${MOCK_BODY}`,
        inputTokens: 10,
        outputTokens: 20,
        model: 'MiniMax-M3',
        stopReason: 'end_turn',
      },
    } as Awaited<ReturnType<ClaudeClient['createCompletion']>>);
    const result = await summarizeSource(
      { createCompletion: complete } as unknown as ClaudeClient,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(complete).toHaveBeenCalledTimes(1);
    const written = readFileSync(join(env.wsRoot, result.value.outputPath), 'utf8');
    expect(written).toContain('type: source-summary');
    expect(written).toContain('compiled_at: 2026-04-06T00:00:00.000Z');
    expect(written).toContain('title: My Research Paper');
  });

  it('writes the API response to wiki/sources/<slug>.md', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const expectedPath = join(env.wsRoot, result.value.outputPath);
    expect(existsSync(expectedPath)).toBe(true);
    expect(result.value.outputPath).toMatch(/^wiki\/sources\/my-research-paper--[0-9a-f]{64}\.md$/);
  });

  // -------------------------------------------------------------------------
  // 2. Output file contains the frontmatter returned by the API
  // -------------------------------------------------------------------------

  it('output file contains the frontmatter from the API response', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const outputAbsPath = join(env.wsRoot, result.value.outputPath);
    const written = readFileSync(outputAbsPath, 'utf-8');
    expect(written).toContain('type: source-summary');
    expect(written).toContain(`source_id: ${SOURCE_ID}`);
    expect(written).toContain('## Summary');
  });

  // -------------------------------------------------------------------------
  // 3. Compilation record inserted in DB
  // -------------------------------------------------------------------------

  it('inserts a compilation record in the database', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const row = env.db
      .prepare<
        [string],
        { source_id: string; type: string; output_path: string; tokens_used: number }
      >(`SELECT source_id, type, output_path, tokens_used FROM compilations WHERE source_id = ?`)
      .get(SOURCE_ID);

    expect(row).not.toBeNull();
    expect(row!.type).toBe('summary');
    expect(row!.output_path).toBe(result.value.outputPath);
    expect(row!.output_path).toMatch(/^wiki\/sources\/my-research-paper--[0-9a-f]{64}\.md$/);
    expect(row!.tokens_used).toBe(700); // 500 + 200
  });

  // -------------------------------------------------------------------------
  // 4. Provenance recorded
  // -------------------------------------------------------------------------

  it('records provenance for the source → output derivation', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const derivResult = getDerivations(env.db, env.wsRoot, SOURCE_ID);
    expect(derivResult.ok).toBe(true);
    if (!derivResult.ok) return;

    // At least one provenance record should exist for compile.summarize.
    const summarizeRecords = derivResult.value.filter((r) => r.operation === 'compile.summarize');
    expect(summarizeRecords.length).toBeGreaterThanOrEqual(1);
    expect(summarizeRecords[0]!.outputPath).toBe(result.value.outputPath);
    expect(summarizeRecords[0]!.outputPath).toMatch(
      /^wiki\/sources\/my-research-paper--[0-9a-f]{64}\.md$/,
    );
    expect(summarizeRecords[0]!.outputType).toBe('summary');
  });

  // -------------------------------------------------------------------------
  // 5. Trace event written
  // -------------------------------------------------------------------------

  it('writes a compile.summarize trace event', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const tracesResult = readTraces(env.db, { eventType: 'compile.summarize' });
    expect(tracesResult.ok).toBe(true);
    if (!tracesResult.ok) return;

    const summarizeTraces = tracesResult.value.filter((t) => t.event_type === 'compile.summarize');
    expect(summarizeTraces.length).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  // 6. Correct token counts returned
  // -------------------------------------------------------------------------

  it('returns correct token counts from the API response', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.inputTokens).toBe(500);
    expect(result.value.outputTokens).toBe(200);
    expect(result.value.tokensUsed).toBe(700);
  });

  // -------------------------------------------------------------------------
  // 7. API error → returns err
  // -------------------------------------------------------------------------

  it('returns err when the Claude API call fails', async () => {
    const client = mockClientError('Claude API rate_limit_error (HTTP 429): Too many requests');
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain('rate_limit_error');

    // Verify no compilation record was inserted on failure.
    // better-sqlite3 returns undefined (not null) when no row matches.
    const row = env.db
      .prepare<[string], { id: string }>(`SELECT id FROM compilations WHERE source_id = ?`)
      .get(SOURCE_ID);
    expect(row).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // 8. Audit log updated
  // -------------------------------------------------------------------------

  it('appends an entry to audit/log.md', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Source body text.',
      SOURCE_PATH,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const logPath = join(env.wsRoot, 'audit', 'log.md');
    expect(existsSync(logPath)).toBe(true);
    const logContents = readFileSync(logPath, 'utf-8');
    expect(logContents).toContain('compile.summarize');
  });

  // -------------------------------------------------------------------------
  // Additional: slug generation from various source paths
  // -------------------------------------------------------------------------

  it('handles source paths with underscores and mixed case in the slug', async () => {
    const altSourcePath = 'raw/papers/My_Research_Paper_2024.pdf';
    const altSourceId = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    insertSource(env.db, altSourceId, altSourcePath);

    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      altSourceId,
      'Source body text.',
      altSourcePath,
      CONTENT_HASH,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Underscores and mixed case → lowercased with hyphens, no extension.
    expect(result.value.outputPath).toMatch(
      /^wiki\/sources\/my-research-paper-2024--[0-9a-f]{64}\.md$/,
    );
  });

  // -------------------------------------------------------------------------
  // Inline output validation (l13.1)
  // -------------------------------------------------------------------------

  it('skips an empty raw source before any Claude call, with a receipted trace', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      '   \n  ', // empty after trim
      SOURCE_PATH,
      CONTENT_HASH,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(CompileSkipError);
    expect((result.error as CompileSkipError).code).toBe('EMPTY_SOURCE');
    // No Claude call was made and no file was written.
    expect((client.createCompletion as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
    expect(
      readdirSync(join(env.wsRoot, 'wiki', 'sources')).filter((name) => name.endsWith('.md')),
    ).toEqual([]);
    const traces = readTraces(env.db, { eventType: 'compile.validation.reject' });
    expect(traces.ok).toBe(true);
    if (traces.ok) expect(traces.value.length).toBe(1);
    const envelope = traceEnvelopes(env.wsRoot).find(
      (entry) => entry.event_type === 'compile.validation.reject',
    );
    expect(envelope?.payload['code']).toBe('EMPTY_SOURCE');
    expect(envelope?.payload).not.toHaveProperty('modelCalls');
  });

  it('retries once then skips-with-trace when the model keeps refusing', async () => {
    const client: ClaudeClient = {
      createCompletion: vi.fn().mockResolvedValue(
        ok({
          content: 'I cannot summarize this document.',
          inputTokens: 100,
          outputTokens: 20,
          model: 'claude-sonnet-4-6',
          stopReason: 'end_turn',
        }),
      ),
    };
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Real source body.',
      SOURCE_PATH,
      CONTENT_HASH,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBeInstanceOf(CompileSkipError);
    // Two attempts (initial + one retry).
    expect((client.createCompletion as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
    expect(
      readdirSync(join(env.wsRoot, 'wiki', 'sources')).filter((name) => name.endsWith('.md')),
    ).toEqual([]);
    const rejection = traceEnvelopes(env.wsRoot).find(
      (entry) => entry.event_type === 'compile.validation.reject',
    );
    expect(rejection?.payload['modelCalls']).toHaveLength(2);
  });

  // Regression: MiniMax-M3 spends the output ceiling on its <think> block. A
  // reply cut off mid-thought strips to '' and used to be traced as
  // EMPTY_OUTPUT, hiding the real cause (4 such skips per nightly run).
  it.each([
    [
      'an empty reply with stopReason length (the adapter output for an unterminated think block)',
      '',
      'length',
    ],
    ['a valid-looking page cut off at the ceiling', MOCK_API_RESPONSE, 'max_tokens'],
  ])(
    'skips-with-trace as OUTPUT_TRUNCATED, without retry, for %s',
    async (_label, content, stopReason) => {
      const complete = vi
        .fn<ClaudeClient['createCompletion']>()
        .mockResolvedValue(
          ok({ content, inputTokens: 7652, outputTokens: 4096, model: 'MiniMax-M3', stopReason }),
        );
      const result = await summarizeSource(
        { createCompletion: complete },
        env.db,
        env.wsRoot,
        SOURCE_ID,
        'Real source body.',
        SOURCE_PATH,
        CONTENT_HASH,
        { maxTokens: 4096 },
      );
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toBeInstanceOf(CompileSkipError);
      expect(result.error.message).toContain('OUTPUT_TRUNCATED');
      expect(complete).toHaveBeenCalledTimes(1);
      expect(
        readdirSync(join(env.wsRoot, 'wiki', 'sources')).filter((name) => name.endsWith('.md')),
      ).toEqual([]);
      const rejection = traceEnvelopes(env.wsRoot).find(
        (entry) => entry.event_type === 'compile.validation.reject',
      );
      expect(rejection?.payload['code']).toBe('OUTPUT_TRUNCATED');
      expect(String(rejection?.payload['detail'])).toContain('4096-token output ceiling');
      expect(String(rejection?.payload['detail'])).toContain(`stop reason ${stopReason}`);
    },
  );

  it('stamps deterministic pass provenance (compiled_by, pass_version, real path/hash) on the page', async () => {
    const client = mockClient(MOCK_API_RESPONSE);
    const result = await summarizeSource(
      client,
      env.db,
      env.wsRoot,
      SOURCE_ID,
      'Real source body.',
      SOURCE_PATH,
      CONTENT_HASH,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const written = readFileSync(join(env.wsRoot, result.value.outputPath), 'utf-8');
    expect(written).toContain('compiled_by: compile.summarize');
    expect(written).toContain('pass_version:');
    expect(written).toContain(`content_hash: ${CONTENT_HASH}`);
    expect(written).toContain(`source_path: ${SOURCE_PATH}`);
  });
});
