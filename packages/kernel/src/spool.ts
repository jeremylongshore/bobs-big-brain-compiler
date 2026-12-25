/**
 * Spool emitter — ICO writer side of the ICO → INTKB spool boundary.
 *
 * Emits compiled L2 / L4 artifacts to a spool directory as JSONL files that
 * INTKB's `ingestFromSpool` reads. Architecture and design decisions in
 * `000-docs/034-AT-NTRP-ecosystem-thesis.md` §4 and the Decision Record at
 * `000-docs/035-AT-DECR-post-thesis-build-direction-2026-05-23.md` §4.1.
 *
 * All functions return `Result<T, Error>` — never throw.
 *
 * Design highlights enforced here (from the 5-agent design review):
 *  - Atomic write via `.tmp + rename` (consistent with the rest of the kernel).
 *  - Deterministic UUID v5 for candidate IDs — re-emitting an unchanged page
 *    produces the same ID; INTKB id-dedupe silently skips.
 *  - Per-emission timestamp file (`spool-YYYY-MM-DDTHHMMSSZ.jsonl`), NOT append
 *    to a dated file (atomicity would be lost on append).
 *  - Manifest sidecar (`<spool-file>.manifest.json`) carries SHA-256 of the
 *    spool file so drift is detectable without an inline round-trip.
 *  - Two trace events: `spool.emit.start` (count + scope) and
 *    `spool.emit.complete` (count + bytes + spool file SHA-256).
 *  - Content hard-cap at `SPOOL_CONTENT_MAX_BYTES` (64 KB); rejects (does NOT
 *    truncate) larger candidates. Truncation in a security boundary is an
 *    anti-pattern.
 *  - `tenantId` is REQUIRED; no fallback. Caller passes it; absent → err.
 *  - Exhaustive switch on the 7 compiled-page types with explicit handling for
 *    all of them (no silent skips). `semantic-index` is skip-with-trace.
 *
 * @module spool
 */

import { createHash } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';

import type { Database } from 'better-sqlite3';
import matter from 'gray-matter';

import {
  type CompiledPageType,
  err,
  ICO_AUTHOR,
  ok,
  type Result,
  SPOOL_CONTENT_MAX_BYTES,
  SPOOL_UUID_NAMESPACE,
  type SpoolMemoryCandidate,
  SpoolMemoryCandidateSchema,
  type SpoolMemoryCategory,
  type SpoolTrustLevel,
} from '@ico/types';

import { writeTrace } from './traces.js';
import { deriveSpoolCandidateId, uuidV5 } from './uuid.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Subset of compiled artifacts the emitter operates over. */
export type SpoolEmitScope = 'wiki' | 'outputs' | 'all';

/** Producer receipt carried in every spool manifest. */
export interface SpoolBatchReceipt {
  /** Stable identity for this producer emission run. */
  batchId: string;
  /** Tenant boundary asserted on every emitted candidate. */
  tenantId: string;
  /** Discovery scope used for this emission. */
  scope: SpoolEmitScope;
  /** Source stamp expected on every emitted candidate. */
  source: 'import' | 'bulk_import';
  /** Trust stamp expected on every emitted candidate. */
  trustLevel: SpoolTrustLevel;
  /** Exact number of candidates in the JSONL body. */
  candidateCount: number;
  /** Per-run ceiling applied before the files become visible. */
  maxCandidates: number;
}

/** Options accepted by `emitSpool`. */
export interface SpoolEmitOptions {
  /**
   * Workspace-relative or absolute path to the spool directory to emit into.
   * If absolute, must resolve to a path inside the workspace OR `$TEAMKB_HOME`
   * (validated by the CLI layer before invocation — see spool command).
   * If relative, resolved against `workspacePath`.
   * Default: `<workspacePath>/spool`.
   */
  outDir?: string;
  /** Which compiled artifacts to emit. */
  scope: SpoolEmitScope;
  /**
   * When true, this is a whole-machine / large digestion (`ico spool emit --bulk`):
   * every candidate is stamped `source: 'bulk_import'` + `trustLevel: 'untrusted'`
   * so INTKB's source-trust policy can gate the flood (5bm.8). Default false — a
   * normal compile stays `source: 'import'`; trust is derived from compiler
   * provenance and is normally `medium`.
   */
  bulkImport?: boolean;
  /**
   * Re-emit every eligible page, including pages whose body hash has already
   * crossed the spool boundary. This is an explicit recovery/rebuild escape
   * hatch; normal runs use the state DB watermark.
   */
  full?: boolean;
  /** Maximum number of candidates a single run may write. */
  maxCandidates?: number;
  /**
   * Tenant identifier emitted on every candidate. REQUIRED — there is no
   * default. The CLI layer enforces this (refuses to emit if absent from
   * workspace config). Per CISO seat in 035-AT-DECR §2.5 + agent BLOCK fix #2.
   */
  tenantId: string;
}

/** Reason a candidate was skipped during emission. */
export interface SpoolSkipReason {
  /** Workspace-relative path of the compiled page that was skipped. */
  path: string;
  /** Machine-readable skip reason code. */
  code:
    | 'CONTENT_TOO_LARGE'
    | 'EMPTY_CONTENT'
    | 'MISSING_TITLE'
    | 'MISSING_TYPE'
    | 'UNMAPPED_PAGE_TYPE'
    | 'SEMANTIC_INDEX_SKIPPED'
    | 'ALREADY_EMITTED'
    | 'BOILERPLATE_SKIPPED'
    | 'INVALID_CANDIDATE';
  /** Human-readable detail. */
  detail: string;
}

/** Successful emission summary. */
export interface SpoolEmitResult {
  /** Absolute path of the spool JSONL file written. */
  spoolFile: string;
  /** Absolute path of the manifest sidecar. */
  manifestFile: string;
  /** Number of candidates written to the spool file. */
  emittedCount: number;
  /** Per-candidate skip reasons surfaced for operator visibility. */
  skipped: SpoolSkipReason[];
  /** SHA-256 hex digest of the spool file content. */
  spoolFileSha256: string;
  /** Byte size of the spool file. */
  spoolFileBytes: number;
}

/** Default guardrail against accidentally re-emitting a whole corpus. */
export const DEFAULT_SPOOL_EMIT_MAX_CANDIDATES = 5000;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Typed errors `emitSpool` returns via the `Result` shape. */
export class SpoolError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'WORKSPACE_NOT_FOUND'
      | 'WIKI_NOT_FOUND'
      | 'OUTPUTS_NOT_FOUND'
      | 'WRITE_FAILED'
      | 'MANIFEST_FAILED'
      | 'TRACE_FAILED'
      | 'NO_TENANT_ID'
      | 'STATE_FAILED'
      | 'INVALID_MAX_CANDIDATES'
      | 'EMIT_LIMIT_EXCEEDED',
  ) {
    super(message);
    this.name = 'SpoolError';
  }
}

interface SpoolEmissionRow {
  page_path: string;
  body_sha256: string;
  tenant_id: string;
  bulk_import: number;
}

function resolveMaxCandidates(opts: SpoolEmitOptions): Result<number, Error> {
  const maxCandidates = opts.maxCandidates ?? DEFAULT_SPOOL_EMIT_MAX_CANDIDATES;
  if (!Number.isSafeInteger(maxCandidates) || maxCandidates < 1) {
    return err(
      new SpoolError(
        `maxCandidates must be a positive safe integer; received ${String(maxCandidates)}`,
        'INVALID_MAX_CANDIDATES',
      ),
    );
  }
  return ok(maxCandidates);
}

function readSpoolEmissions(db: Database): Result<Map<string, SpoolEmissionRow>, Error> {
  try {
    const rows = db
      .prepare<
        [],
        SpoolEmissionRow
      >('SELECT page_path, body_sha256, tenant_id, bulk_import FROM spool_emissions')
      .all();
    return ok(new Map(rows.map((row) => [row.page_path, row])));
  } catch (e) {
    return err(
      new SpoolError(
        `Failed to read spool emission watermark: ${e instanceof Error ? e.message : String(e)}`,
        'STATE_FAILED',
      ),
    );
  }
}

function recordSpoolEmissions(
  db: Database,
  pages: ReadonlyArray<{ page: CompiledPage; tenantId: string; bulkImport: boolean }>,
  scope: SpoolEmitScope,
  emittedAt: string,
  spoolFile: string,
): Result<void, Error> {
  if (pages.length === 0) return ok(undefined);
  try {
    const upsert = db.prepare<
      [string, string, string, number, SpoolEmitScope, string, string],
      void
    >(
      `INSERT INTO spool_emissions
         (page_path, body_sha256, tenant_id, bulk_import, scope, emitted_at, spool_file)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(page_path) DO UPDATE SET
         body_sha256 = excluded.body_sha256,
         tenant_id = excluded.tenant_id,
         bulk_import = excluded.bulk_import,
         scope = excluded.scope,
         emitted_at = excluded.emitted_at,
         spool_file = excluded.spool_file`,
    );
    const writeAll = db.transaction(() => {
      for (const { page, tenantId, bulkImport } of pages) {
        upsert.run(
          page.relPath,
          page.bodySha256,
          tenantId,
          bulkImport ? 1 : 0,
          scope,
          emittedAt,
          spoolFile,
        );
      }
    });
    writeAll();
    return ok(undefined);
  } catch (e) {
    return err(
      new SpoolError(
        `Failed to record spool emission watermark: ${e instanceof Error ? e.message : String(e)}`,
        'STATE_FAILED',
      ),
    );
  }
}

function matchesSpoolWatermark(
  row: SpoolEmissionRow | undefined,
  page: CompiledPage,
  opts: SpoolEmitOptions,
): boolean {
  return (
    row !== undefined &&
    row.body_sha256 === page.bodySha256 &&
    row.tenant_id === opts.tenantId &&
    row.bulk_import === (opts.bulkImport === true ? 1 : 0)
  );
}

// ---------------------------------------------------------------------------
// UUID v5: the candidate-ID derivation now lives in `./uuid.ts` so it is a
// single, importable source of truth shared byte-for-byte with INTKB (the spool
// consumer). See `deriveSpoolCandidateId` / `uuidV5` imported above.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Internal: page-type → category mapping (exhaustive)
// ---------------------------------------------------------------------------

/**
 * Result of mapping a compiled page type to an INTKB `MemoryCategory`.
 * `null` means the page type was deliberately skipped (e.g. `semantic-index`).
 */
type CategoryMapResult =
  | { category: SpoolMemoryCategory }
  | { skip: 'SEMANTIC_INDEX_SKIPPED' | 'UNMAPPED_PAGE_TYPE'; detail: string };

/**
 * Exhaustive mapping from ICO compiled-page types to INTKB memory categories.
 * Every value in `CompiledPageType` MUST be handled here; the `default` arm
 * surfaces a SKIPPED_UNMAPPED_TYPE skip so a future addition to the page-type
 * enum doesn't silently disappear from the spool.
 */
function mapPageTypeToCategory(pageType: CompiledPageType): CategoryMapResult {
  switch (pageType) {
    case 'source-summary':
      return { category: 'reference' };
    case 'concept':
      return { category: 'pattern' };
    case 'topic':
      return { category: 'architecture' };
    case 'entity':
      return { category: 'reference' };
    case 'contradiction':
      return { category: 'troubleshooting' };
    case 'open-question':
      // No clean INTKB category for open questions; emit as `reference` so the
      // curator sees them, but flag in the title prefix on the candidate.
      return { category: 'reference' };
    case 'semantic-index':
      return {
        skip: 'SEMANTIC_INDEX_SKIPPED',
        detail: 'semantic-index is a derived view, not durable memory content',
      };
    default: {
      // Exhaustiveness guard — the `never` cast fires a TS error if a new
      // CompiledPageType is added without a switch case here.
      const _exhaustive: never = pageType;
      return {
        skip: 'UNMAPPED_PAGE_TYPE',
        detail: `unmapped CompiledPageType ${String(_exhaustive)} — add a case in spool.ts mapPageTypeToCategory`,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Internal: page discovery
// ---------------------------------------------------------------------------

/** Workspace-relative wiki subdirectories that contain compiled pages. */
const WIKI_DIRS = [
  'sources',
  'concepts',
  'topics',
  'entities',
  'contradictions',
  'open-questions',
] as const;

/** Workspace-relative output subdirectories that contain promotable artifacts. */
const OUTPUT_DIRS = ['reports', 'slides'] as const;

interface CompiledPage {
  /** Workspace-relative path (e.g. `wiki/concepts/foo.md`). */
  relPath: string;
  /** Absolute filesystem path. */
  absPath: string;
  /** Frontmatter as parsed by gray-matter. */
  frontmatter: Record<string, unknown>;
  /** Body content (post-frontmatter). */
  body: string;
  /** Computed SHA-256 of the body. */
  bodySha256: string;
}

function readCompiledPagesIn(
  workspacePath: string,
  subdirs: ReadonlyArray<string>,
  parent: 'wiki' | 'outputs',
): CompiledPage[] {
  const pages: CompiledPage[] = [];
  for (const sub of subdirs) {
    const dirAbs = join(workspacePath, parent, sub);
    if (!existsSync(dirAbs)) continue;
    let files: string[];
    try {
      files = readdirSync(dirAbs).filter((f) => f.endsWith('.md') && f !== '.gitkeep');
    } catch {
      continue;
    }
    for (const filename of files) {
      const absPath = join(dirAbs, filename);
      try {
        const raw = readFileSync(absPath, 'utf-8');
        const parsed = matter(raw);
        const body = parsed.content.trim();
        const bodySha256 = createHash('sha256').update(body).digest('hex');
        pages.push({
          relPath: `${parent}/${sub}/${filename}`,
          absPath,
          frontmatter: parsed.data,
          body,
          bodySha256,
        });
      } catch {
        // Unreadable / unparseable files are silently dropped from discovery —
        // the equivalent failure mode is already accepted by INTKB's reader.
        // The kernel's job here is to emit what's emittable, not to fix corpus
        // integrity issues. A future `ico lint` extension can flag those.
        continue;
      }
    }
  }
  return pages;
}

/**
 * The "page type" string we use for mapping. For wiki pages this is the
 * `type` field in frontmatter. For outputs (reports/slides) we fall back to
 * the subdirectory name. Outputs are mapped onto `topic` for category
 * purposes since they are cross-source synthesis artifacts.
 */
function inferPageType(page: CompiledPage, parent: 'wiki' | 'outputs'): CompiledPageType | null {
  const declared = declaredPageType(page, parent);
  if (declared !== null || !hasNonEmptyString(page.frontmatter['promoted_from'])) return declared;
  // Promotions made before `ico promote` stamped `type`: the wiki directory
  // records the target type the operator chose.
  return PROMOTED_DIR_PAGE_TYPE[page.relPath.split('/')[1] ?? ''] ?? null;
}

const PROMOTED_DIR_PAGE_TYPE: Readonly<Record<string, CompiledPageType>> = {
  topics: 'topic',
  concepts: 'concept',
  entities: 'entity',
  sources: 'source-summary',
};

function declaredPageType(page: CompiledPage, parent: 'wiki' | 'outputs'): CompiledPageType | null {
  if (parent === 'outputs') {
    // Reports + slides → treat as topic-equivalent. Returning a real value
    // from CompiledPageType keeps the exhaustive switch in
    // mapPageTypeToCategory honest.
    return 'topic';
  }
  const t = page.frontmatter['type'];
  if (typeof t !== 'string') return null;
  // Validated via the exhaustive switch in mapPageTypeToCategory.
  switch (t) {
    case 'source-summary':
    case 'concept':
    case 'topic':
    case 'entity':
    case 'contradiction':
    case 'open-question':
    case 'semantic-index':
      return t;
    default:
      return null;
  }
}

/**
 * Explain WHY a page yielded no usable page type, so the MISSING_TYPE skip is
 * actionable instead of a catch-all. The dominant real-world cause is a page the
 * model emitted without the opening `---` frontmatter fence: gray-matter then
 * parses zero frontmatter keys, so `type` is absent (bead
 * intentional-cognition-os-57c). Distinguish that from a present-but-unrecognised
 * `type` value and from a fenced page that simply omitted `type`.
 */
function describeMissingType(page: CompiledPage): string {
  if (Object.keys(page.frontmatter).length === 0) {
    return "no parseable frontmatter — page is missing the opening '---' fence (or the YAML failed to parse)";
  }
  const t = page.frontmatter['type'];
  if (typeof t === 'string') {
    return `frontmatter type "${t}" is not a recognised CompiledPageType`;
  }
  return "frontmatter has no 'type' field";
}

// ---------------------------------------------------------------------------
// Internal: deterministic spool quality gate
// ---------------------------------------------------------------------------

const MIN_QUALITY_WORDS = 20;
const SPOOL_TRUST_LEVELS: readonly SpoolTrustLevel[] = ['high', 'medium', 'low', 'untrusted'];

interface SpoolQualitySignals {
  lowConfidence: boolean;
  duplicateSuspect: boolean;
  boilerplateReason: string | null;
}

function isSpoolTrustLevel(value: unknown): value is SpoolTrustLevel {
  return typeof value === 'string' && SPOOL_TRUST_LEVELS.includes(value as SpoolTrustLevel);
}

function hasNonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

function frontmatterBoolean(page: CompiledPage, keys: readonly string[]): boolean {
  return keys.some((key) => {
    const value = page.frontmatter[key];
    return value === true || value === 'true';
  });
}

function pageTitle(page: CompiledPage): string {
  const title = page.frontmatter['title'];
  return hasNonEmptyString(title) ? String(title).trim() : basename(page.relPath, '.md');
}

/** Normalize human titles so punctuation/case differences cannot hide duplicates. */
function normalizeTitle(title: string): string {
  return title
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

interface DiscoveredPage {
  page: CompiledPage;
  parent: 'wiki' | 'outputs';
}

/**
 * Count titles over the pages that can cross the spool boundary. A page the
 * emitter always refuses is never a second copy of anything downstream, so it
 * must not mark a lone candidate as a duplicate. Pages skipped only because
 * they were already emitted do count: their copy is downstream.
 */
function countNormalizedTitles(discovered: ReadonlyArray<DiscoveredPage>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { page, parent } of discovered) {
    const pageType = inferPageType(page, parent);
    if (
      pageType === null ||
      'skip' in mapPageTypeToCategory(pageType) ||
      page.body.length === 0 ||
      Buffer.byteLength(page.body, 'utf-8') > SPOOL_CONTENT_MAX_BYTES ||
      boilerplateReason(page) !== null
    ) {
      continue;
    }
    const key = normalizeTitle(pageTitle(page));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function hasCompilationProvenance(page: CompiledPage): boolean {
  const compiledAt = page.frontmatter['compiled_at'];
  const hasCompiledAt =
    hasNonEmptyString(compiledAt) ||
    (compiledAt instanceof Date && !Number.isNaN(compiledAt.getTime()));
  return hasCompiledAt && hasNonEmptyString(page.frontmatter['model']);
}

/**
 * Derive the trust floor for the whole batch. A single page with incomplete
 * compiler provenance downgrades the batch so the manifest receipt remains
 * an exact trust assertion for every JSONL candidate.
 */
function deriveBatchTrustLevel(
  pages: ReadonlyArray<CompiledPage>,
  bulkImport: boolean,
): SpoolTrustLevel {
  if (bulkImport) return 'untrusted';
  if (pages.length === 0) return 'medium';

  const declaredLevels = pages.map((page): SpoolTrustLevel => {
    if (!hasCompilationProvenance(page)) return 'low';
    const declared = page.frontmatter['trustLevel'] ?? page.frontmatter['trust_level'];
    return isSpoolTrustLevel(declared) ? declared : 'medium';
  });
  if (declaredLevels.includes('untrusted')) return 'untrusted';
  if (declaredLevels.includes('low')) return 'low';
  if (declaredLevels.every((level) => level === 'high')) return 'high';
  return 'medium';
}

function boilerplateReason(page: CompiledPage): string | null {
  const identity = `${page.relPath} ${pageTitle(page)}`.toLocaleLowerCase('en-US');
  const body = page.body.toLocaleLowerCase('en-US');
  const hasLicenseIdentity = /(?:^|[\\/\s_.-])licen[cs]e(?:$|[\\/\s_.-])/.test(identity);
  const hasContributingIdentity = /(?:^|[\\/\s_.-])contributing(?:$|[\\/\s_.-])/.test(identity);
  const hasConductIdentity = /code[\\s_.-]*of[\\s_.-]*conduct/.test(identity);

  if (
    hasLicenseIdentity &&
    /(permission is hereby granted|redistribution and use|apache license|mit license|gnu general public license)/.test(
      body,
    )
  ) {
    return 'license boilerplate';
  }
  if (
    hasContributingIdentity &&
    /(how to contribute|pull request|development setup|bug report)/.test(body)
  ) {
    return 'contributing boilerplate';
  }
  if (
    hasConductIdentity &&
    /(expected behavior|unacceptable behavior|enforcement|be kind|be respectful)/.test(body)
  ) {
    return 'code-of-conduct boilerplate';
  }
  return null;
}

function assessPageQuality(
  page: CompiledPage,
  duplicateTitleCounts: ReadonlyMap<string, number>,
): SpoolQualitySignals {
  const body = page.body.toLocaleLowerCase('en-US');
  const lowConfidence =
    frontmatterBoolean(page, [
      'truncated',
      'fence_repaired',
      'fenceRepaired',
      'frontmatter_repaired',
      'frontmatterRepaired',
    ]) ||
    /(?:\[\.\.\.truncated\]|\[truncated\]|truncated\s*:\s*true)/.test(body) ||
    /(?:frontmatter|yaml)\s+(?:fence\s+)?repaired/.test(body) ||
    body.split(/\s+/u).filter(Boolean).length < MIN_QUALITY_WORDS;
  const duplicateSuspect = (duplicateTitleCounts.get(normalizeTitle(pageTitle(page))) ?? 0) > 1;

  return {
    lowConfidence,
    duplicateSuspect,
    boilerplateReason: boilerplateReason(page),
  };
}

// ---------------------------------------------------------------------------
// Internal: candidate builder
// ---------------------------------------------------------------------------

/** Build a SpoolMemoryCandidate from a discovered compiled page. */
function buildCandidate(
  page: CompiledPage,
  pageType: CompiledPageType,
  category: SpoolMemoryCategory,
  tenantId: string,
  workspaceId: string,
  bulkImport: boolean,
  trustLevel: SpoolTrustLevel,
  quality: SpoolQualitySignals,
): SpoolMemoryCandidate {
  const title = pageTitle(page);
  // Prefix open-question titles so the curator sees them as questions.
  const finalTitle = pageType === 'open-question' ? `Open question: ${title}` : title;
  const candidateId = deriveSpoolCandidateId(workspaceId, page.relPath, page.bodySha256);

  const tagsRaw = page.frontmatter['tags'];
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.filter((t): t is string => typeof t === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(t))
    : [];

  return {
    schemaVersion: '1',
    id: candidateId,
    status: 'inbox',
    source: bulkImport ? 'bulk_import' : 'import',
    content: page.body,
    title: finalTitle,
    category,
    trustLevel,
    author: ICO_AUTHOR,
    tenantId,
    metadata: {
      filePaths: [page.relPath],
      projectContext: 'intentional-cognition-os',
      tags,
    },
    prePolicyFlags: {
      // Secret detection remains an INTKB policy responsibility. ICO only
      // contributes deterministic quality signals visible at the boundary.
      potentialSecret: false,
      lowConfidence: quality.lowConfidence,
      duplicateSuspect: quality.duplicateSuspect,
    },
    capturedAt: new Date().toISOString(), // Zod 4 datetime requires Z-suffix
  };
}

// ---------------------------------------------------------------------------
// Internal: atomic write + manifest
// ---------------------------------------------------------------------------

function spoolFilename(now: Date): string {
  const iso = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  // iso is now `YYYYMMDDTHHMMSSZ`; reformat to readable spool-YYYY-MM-DDTHHMMSSZ
  const yyyy = iso.slice(0, 4);
  const mm = iso.slice(4, 6);
  const dd = iso.slice(6, 8);
  const t = iso.slice(8);
  return `spool-${yyyy}-${mm}-${dd}T${t.slice(1)}.jsonl`;
}

interface WriteOutcome {
  spoolFile: string;
  manifestFile: string;
  spoolFileSha256: string;
  spoolFileBytes: number;
}

function atomicWriteSpool(
  outDirAbs: string,
  filename: string,
  jsonlBody: string,
  candidateIds: string[],
  batchReceipt: SpoolBatchReceipt,
  emittedAt: string,
  schemaVersion: string,
): Result<WriteOutcome, Error> {
  const spoolFile = join(outDirAbs, filename);
  const spoolTmp = `${spoolFile}.tmp`;
  const manifestFile = `${spoolFile}.manifest.json`;
  const manifestTmp = `${manifestFile}.tmp`;
  // FD-based open + write — mirrors the canonical CodeQL-accepted form used
  // by kernel/src/audit/writeTrace.ts (v1.5.1–2). O_EXCL guarantees the .tmp
  // path does not already exist, defeating a symlink-swap TOCTOU.
  // CodeQL js/insecure-temporary-file accepts this form; it does not accept
  // writeFileSync(..., { flag: 'wx' }) as an O_EXCL equivalent even though
  // the runtime semantics are identical.
  const O_FLAGS = fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY;
  const MODE = 0o600;
  let spoolFd = -1;
  let manifestFd = -1;
  let manifestPublished = false;
  try {
    // A process killed mid-write (no catch block runs) leaves `.tmp` files
    // behind; O_EXCL would then fail every retry that lands on the same
    // second-granularity filename. Only this function ever creates these
    // names, so clear them first (rmSync removes a symlink itself, never its
    // target, so the O_EXCL anti-TOCTOU property is preserved).
    rmSync(spoolTmp, { force: true });
    rmSync(manifestTmp, { force: true });
    spoolFd = openSync(spoolTmp, O_FLAGS, MODE);
    writeSync(spoolFd, jsonlBody, null, 'utf-8');
    const bytes = fstatSync(spoolFd).size;
    closeSync(spoolFd);
    spoolFd = -1;

    const sha256 = createHash('sha256').update(jsonlBody, 'utf-8').digest('hex');
    const manifest = {
      schemaVersion,
      emittedAt,
      emittedCount: candidateIds.length,
      spoolFile: filename,
      spoolFileBytes: bytes,
      spoolFileSha256: sha256,
      candidateIds,
      batchReceipt,
    };
    manifestFd = openSync(manifestTmp, O_FLAGS, MODE);
    writeSync(manifestFd, JSON.stringify(manifest, null, 2) + '\n', null, 'utf-8');
    closeSync(manifestFd);
    manifestFd = -1;
    renameSync(manifestTmp, manifestFile);
    manifestPublished = true;
    // Publish the spool body last. A crash can leave an orphan manifest, which
    // the audit surface reports, but cannot leave a visible candidate file
    // without its receipt and hash sidecar (l13.4).
    renameSync(spoolTmp, spoolFile);

    return ok({ spoolFile, manifestFile, spoolFileSha256: sha256, spoolFileBytes: bytes });
  } catch (e) {
    // Ensure any FD opened above is closed on the error path. The reset to -1
    // after each closeSync above means these only fire if the corresponding
    // openSync or writeSync threw before the close.
    if (spoolFd !== -1) {
      try {
        closeSync(spoolFd);
      } catch {
        /* swallow — original error wins */
      }
    }
    if (manifestFd !== -1) {
      try {
        closeSync(manifestFd);
      } catch {
        /* swallow — original error wins */
      }
    }
    // Best-effort cleanup so a failed emit leaves no staged or half-published
    // artifacts. The spool body is never visible here (it is renamed last), so
    // removing the published manifest cannot orphan a live spool.
    for (const stale of manifestPublished
      ? [spoolTmp, manifestTmp, manifestFile]
      : [spoolTmp, manifestTmp]) {
      try {
        rmSync(stale, { force: true });
      } catch {
        /* swallow — original error wins */
      }
    }
    return err(e instanceof Error ? e : new Error(String(e)));
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Emit a spool batch from the workspace's compiled artifacts.
 *
 * Reads compiled pages of the requested scope, maps each to a
 * `SpoolMemoryCandidate`, validates against the mirrored Zod schema, writes
 * the JSONL spool file + manifest sidecar atomically, and emits a pair of
 * `spool.emit.start` / `spool.emit.complete` trace events with the file's
 * SHA-256 in the complete payload.
 *
 * The separate `dryRunSpool` helper shares the discovery, watermark, and
 * ceiling rules without writing spool files or traces.
 *
 * @param db            - Open better-sqlite3 database with migrations applied.
 * @param workspacePath - Absolute path to the workspace root.
 * @param opts          - Emission options. `tenantId` is REQUIRED.
 * @returns `ok(SpoolEmitResult)` on success, or `err(Error)` on failure.
 */
export function emitSpool(
  db: Database,
  workspacePath: string,
  opts: SpoolEmitOptions,
): Result<SpoolEmitResult, Error> {
  if (!existsSync(workspacePath)) {
    return err(new SpoolError(`Workspace not found at ${workspacePath}`, 'WORKSPACE_NOT_FOUND'));
  }
  if (typeof opts.tenantId !== 'string' || opts.tenantId.trim() === '') {
    return err(
      new SpoolError(
        'tenantId is required for spool emission to prevent cross-tenant data leakage. Set spool.tenantId in .ico/config.json.',
        'NO_TENANT_ID',
      ),
    );
  }

  const maxResult = resolveMaxCandidates(opts);
  if (!maxResult.ok) return maxResult;
  const watermarkResult = opts.full
    ? ok(new Map<string, SpoolEmissionRow>())
    : readSpoolEmissions(db);
  if (!watermarkResult.ok) return watermarkResult;
  const watermark = watermarkResult.value;

  // Resolve output directory.
  const outDirAbs = opts.outDir
    ? resolve(workspacePath, opts.outDir)
    : resolve(workspacePath, 'spool');
  if (!existsSync(outDirAbs)) {
    // Auto-create only when inside the workspace; outside paths must be
    // operator-prepared (the CLI layer also validates this).
    const inside = outDirAbs.startsWith(resolve(workspacePath) + '/');
    if (!inside) {
      return err(
        new SpoolError(
          `Spool output directory does not exist: ${outDirAbs}. Create it first or set --out to a path inside the workspace.`,
          'WRITE_FAILED',
        ),
      );
    }
    try {
      mkdirSync(outDirAbs, { recursive: true });
    } catch (e) {
      return err(e instanceof Error ? e : new Error(String(e)));
    }
  }

  const workspaceId = basename(resolve(workspacePath));
  const skipped: SpoolSkipReason[] = [];
  const candidates: SpoolMemoryCandidate[] = [];
  const emittedPages: Array<{ page: CompiledPage; tenantId: string; bulkImport: boolean }> = [];

  // ---------------------------------------------------------------------
  // Stage A: discover compiled pages per requested scope
  // ---------------------------------------------------------------------
  const wantWiki = opts.scope === 'wiki' || opts.scope === 'all';
  const wantOutputs = opts.scope === 'outputs' || opts.scope === 'all';

  const discovered: DiscoveredPage[] = [];
  if (wantWiki) {
    for (const page of readCompiledPagesIn(workspacePath, WIKI_DIRS, 'wiki')) {
      discovered.push({ page, parent: 'wiki' });
    }
  }
  if (wantOutputs) {
    for (const page of readCompiledPagesIn(workspacePath, OUTPUT_DIRS, 'outputs')) {
      discovered.push({ page, parent: 'outputs' });
    }
  }
  const discoveredPages = discovered.map(({ page }) => page);
  const duplicateTitleCounts = countNormalizedTitles(discovered);
  const batchTrustLevel = deriveBatchTrustLevel(discoveredPages, opts.bulkImport === true);
  let lowConfidenceCount = 0;
  let duplicateSuspectCount = 0;
  let boilerplateSkippedCount = 0;

  // ---------------------------------------------------------------------
  // Stage B: emit start trace
  // ---------------------------------------------------------------------
  const startedAt = new Date().toISOString();
  const batchId = uuidV5(SPOOL_UUID_NAMESPACE, `batch\x00${startedAt}\x00${opts.scope}`);
  const startTrace = writeTrace(
    db,
    workspacePath,
    'spool.emit.start',
    {
      batchId,
      scope: opts.scope,
      tenantId: opts.tenantId,
      discoveredCount: discovered.length,
      full: opts.full === true,
      bulkImport: opts.bulkImport === true,
      maxCandidates: maxResult.value,
      qualityGate: 'v1',
      trustLevel: batchTrustLevel,
      outDir: outDirAbs,
    },
    { summary: `spool.emit.start: scope=${opts.scope} discovered=${discovered.length}` },
  );
  if (!startTrace.ok) {
    return err(
      new SpoolError(`Failed to write start trace: ${startTrace.error.message}`, 'TRACE_FAILED'),
    );
  }

  // ---------------------------------------------------------------------
  // Stage C: build + validate candidates
  // ---------------------------------------------------------------------
  for (const { page, parent } of discovered) {
    const pageType = inferPageType(page, parent);
    if (pageType === null) {
      skipped.push({
        path: page.relPath,
        code: 'MISSING_TYPE',
        detail: describeMissingType(page),
      });
      continue;
    }
    const mapped = mapPageTypeToCategory(pageType);
    if ('skip' in mapped) {
      skipped.push({ path: page.relPath, code: mapped.skip, detail: mapped.detail });
      continue;
    }
    if (page.body.length === 0) {
      skipped.push({
        path: page.relPath,
        code: 'EMPTY_CONTENT',
        detail: 'body is empty after frontmatter strip',
      });
      continue;
    }
    if (Buffer.byteLength(page.body, 'utf-8') > SPOOL_CONTENT_MAX_BYTES) {
      skipped.push({
        path: page.relPath,
        code: 'CONTENT_TOO_LARGE',
        detail: `body exceeds ${SPOOL_CONTENT_MAX_BYTES} byte cap; refusing rather than truncating`,
      });
      continue;
    }
    if (!opts.full && matchesSpoolWatermark(watermark.get(page.relPath), page, opts)) {
      skipped.push({
        path: page.relPath,
        code: 'ALREADY_EMITTED',
        detail: 'body hash, tenant, and emission mode match the last successful spool emission',
      });
      continue;
    }
    const quality = assessPageQuality(page, duplicateTitleCounts);
    if (quality.boilerplateReason !== null) {
      boilerplateSkippedCount += 1;
      skipped.push({
        path: page.relPath,
        code: 'BOILERPLATE_SKIPPED',
        detail: `${quality.boilerplateReason}; deterministic spool quality gate refused the page`,
      });
      continue;
    }
    if (quality.lowConfidence) lowConfidenceCount += 1;
    if (quality.duplicateSuspect) duplicateSuspectCount += 1;
    const candidate = buildCandidate(
      page,
      pageType,
      mapped.category,
      opts.tenantId,
      workspaceId,
      opts.bulkImport === true,
      batchTrustLevel,
      quality,
    );
    const parsed = SpoolMemoryCandidateSchema.safeParse(candidate);
    if (!parsed.success) {
      skipped.push({
        path: page.relPath,
        code: 'INVALID_CANDIDATE',
        detail: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      continue;
    }
    candidates.push(parsed.data);
    emittedPages.push({
      page,
      tenantId: opts.tenantId,
      bulkImport: opts.bulkImport === true,
    });
    if (candidates.length > maxResult.value) {
      const refusalTrace = writeTrace(
        db,
        workspacePath,
        'spool.emit.refused',
        {
          batchId,
          scope: opts.scope,
          tenantId: opts.tenantId,
          full: opts.full === true,
          bulkImport: opts.bulkImport === true,
          discoveredCount: discovered.length,
          candidateCount: candidates.length,
          maxCandidates: maxResult.value,
        },
        {
          summary: `spool.emit.refused: candidate count ${candidates.length} exceeds max ${maxResult.value}`,
        },
      );
      if (!refusalTrace.ok) {
        return err(
          new SpoolError(
            `Failed to write emission-limit trace: ${refusalTrace.error.message}`,
            'TRACE_FAILED',
          ),
        );
      }
      return err(
        new SpoolError(
          `Spool emission refused: ${candidates.length} eligible candidates exceeds the per-run limit of ${maxResult.value}. ` +
            'Use an incremental run, or explicitly raise --max-candidates for a deliberate rebuild.',
          'EMIT_LIMIT_EXCEEDED',
        ),
      );
    }
  }

  // ---------------------------------------------------------------------
  // Stage D: serialise + atomic write + manifest
  // ---------------------------------------------------------------------
  const filename = spoolFilename(new Date());
  const jsonlBody =
    candidates.map((c) => JSON.stringify(c)).join('\n') + (candidates.length > 0 ? '\n' : '');
  const writeResult = atomicWriteSpool(
    outDirAbs,
    filename,
    jsonlBody,
    candidates.map((c) => c.id),
    {
      batchId,
      tenantId: opts.tenantId,
      scope: opts.scope,
      source: opts.bulkImport === true ? 'bulk_import' : 'import',
      trustLevel: batchTrustLevel,
      candidateCount: candidates.length,
      maxCandidates: maxResult.value,
    },
    startedAt,
    '1',
  );
  if (!writeResult.ok) {
    return err(
      new SpoolError(`Failed to write spool: ${writeResult.error.message}`, 'WRITE_FAILED'),
    );
  }
  const { spoolFile, manifestFile, spoolFileSha256, spoolFileBytes } = writeResult.value;

  // ---------------------------------------------------------------------
  // Stage E: emit complete trace
  // ---------------------------------------------------------------------
  const completeTrace = writeTrace(
    db,
    workspacePath,
    'spool.emit.complete',
    {
      batchId,
      scope: opts.scope,
      tenantId: opts.tenantId,
      emittedCount: candidates.length,
      skippedCount: skipped.length,
      watermarkSkippedCount: skipped.filter((s) => s.code === 'ALREADY_EMITTED').length,
      boilerplateSkippedCount,
      lowConfidenceCount,
      duplicateSuspectCount,
      full: opts.full === true,
      bulkImport: opts.bulkImport === true,
      maxCandidates: maxResult.value,
      qualityGate: 'v1',
      trustLevel: batchTrustLevel,
      spoolFile: basename(spoolFile),
      manifestFile: basename(manifestFile),
      spoolFileBytes,
      spoolFileSha256,
    },
    {
      summary: `spool.emit.complete: emitted=${candidates.length} skipped=${skipped.length} bytes=${spoolFileBytes}`,
    },
  );
  if (!completeTrace.ok) {
    return err(
      new SpoolError(
        `Failed to write complete trace: ${completeTrace.error.message}`,
        'TRACE_FAILED',
      ),
    );
  }

  const recordResult = recordSpoolEmissions(
    db,
    emittedPages,
    opts.scope,
    startedAt,
    basename(spoolFile),
  );
  if (!recordResult.ok) return recordResult;

  return ok({
    spoolFile,
    manifestFile,
    emittedCount: candidates.length,
    skipped,
    spoolFileSha256,
    spoolFileBytes,
  });
}

/**
 * Same as `emitSpool` but does NOT write spool files or traces — used by the CLI dry-run
 * path. Returns a structure-only summary suitable for printing; never reveals
 * candidate `content` (per agent BLOCK fix #2: dry-run prints structure
 * only to avoid streaming secrets to CI logs). When a database is supplied,
 * the preview applies the same emission watermark as a live run.
 */
export interface SpoolDryRunSummary {
  scope: SpoolEmitScope;
  tenantId: string;
  outDir: string;
  wouldEmit: Array<{
    id: string;
    title: string;
    category: SpoolMemoryCategory;
    sourcePath: string;
    contentBytes: number;
  }>;
  skipped: SpoolSkipReason[];
}

export interface SpoolDryRunOptions extends SpoolEmitOptions {
  /**
   * Workspace-relative pages the live run would quarantine before emitting
   * (see `reconcileWorkspace` with `dryRun`). They are left out entirely, as
   * they would be gone by the time the live run looked.
   */
  excludePaths?: ReadonlySet<string>;
}

export function dryRunSpool(
  workspacePath: string,
  opts: SpoolDryRunOptions,
  db?: Database,
): Result<SpoolDryRunSummary, Error> {
  if (!existsSync(workspacePath)) {
    return err(new SpoolError(`Workspace not found at ${workspacePath}`, 'WORKSPACE_NOT_FOUND'));
  }
  if (typeof opts.tenantId !== 'string' || opts.tenantId.trim() === '') {
    return err(
      new SpoolError(
        'tenantId is required for spool emission to prevent cross-tenant data leakage. Set spool.tenantId in .ico/config.json.',
        'NO_TENANT_ID',
      ),
    );
  }

  const maxResult = resolveMaxCandidates(opts);
  if (!maxResult.ok) return maxResult;
  const watermarkResult =
    opts.full || db === undefined
      ? ok(new Map<string, SpoolEmissionRow>())
      : readSpoolEmissions(db);
  if (!watermarkResult.ok) return watermarkResult;
  const watermark = watermarkResult.value;

  const outDirAbs = opts.outDir
    ? resolve(workspacePath, opts.outDir)
    : resolve(workspacePath, 'spool');
  const workspaceId = basename(resolve(workspacePath));
  const wouldEmit: SpoolDryRunSummary['wouldEmit'] = [];
  const skipped: SpoolSkipReason[] = [];

  const wantWiki = opts.scope === 'wiki' || opts.scope === 'all';
  const wantOutputs = opts.scope === 'outputs' || opts.scope === 'all';
  const discovered: DiscoveredPage[] = [];
  if (wantWiki) {
    for (const page of readCompiledPagesIn(workspacePath, WIKI_DIRS, 'wiki')) {
      if (opts.excludePaths?.has(page.relPath) === true) continue;
      discovered.push({ page, parent: 'wiki' });
    }
  }
  if (wantOutputs) {
    for (const page of readCompiledPagesIn(workspacePath, OUTPUT_DIRS, 'outputs')) {
      discovered.push({ page, parent: 'outputs' });
    }
  }
  const discoveredPages = discovered.map(({ page }) => page);
  const duplicateTitleCounts = countNormalizedTitles(discovered);
  const batchTrustLevel = deriveBatchTrustLevel(discoveredPages, opts.bulkImport === true);

  for (const { page, parent } of discovered) {
    const pageType = inferPageType(page, parent);
    if (pageType === null) {
      skipped.push({
        path: page.relPath,
        code: 'MISSING_TYPE',
        detail: describeMissingType(page),
      });
      continue;
    }
    const mapped = mapPageTypeToCategory(pageType);
    if ('skip' in mapped) {
      skipped.push({ path: page.relPath, code: mapped.skip, detail: mapped.detail });
      continue;
    }
    const bytes = Buffer.byteLength(page.body, 'utf-8');
    if (page.body.length === 0) {
      skipped.push({ path: page.relPath, code: 'EMPTY_CONTENT', detail: 'body empty' });
      continue;
    }
    if (bytes > SPOOL_CONTENT_MAX_BYTES) {
      skipped.push({
        path: page.relPath,
        code: 'CONTENT_TOO_LARGE',
        detail: `${bytes} > ${SPOOL_CONTENT_MAX_BYTES}`,
      });
      continue;
    }
    if (!opts.full && matchesSpoolWatermark(watermark.get(page.relPath), page, opts)) {
      skipped.push({
        path: page.relPath,
        code: 'ALREADY_EMITTED',
        detail: 'body hash, tenant, and emission mode match the last successful spool emission',
      });
      continue;
    }
    const quality = assessPageQuality(page, duplicateTitleCounts);
    if (quality.boilerplateReason !== null) {
      skipped.push({
        path: page.relPath,
        code: 'BOILERPLATE_SKIPPED',
        detail: `${quality.boilerplateReason}; deterministic spool quality gate refused the page`,
      });
      continue;
    }
    const cand = buildCandidate(
      page,
      pageType,
      mapped.category,
      opts.tenantId,
      workspaceId,
      opts.bulkImport === true,
      batchTrustLevel,
      quality,
    );
    wouldEmit.push({
      id: cand.id,
      title: cand.title,
      category: cand.category,
      sourcePath: page.relPath,
      contentBytes: bytes,
    });
    if (wouldEmit.length > maxResult.value) {
      return err(
        new SpoolError(
          `Dry-run refused: ${wouldEmit.length} eligible candidates exceeds the per-run limit of ${maxResult.value}. ` +
            'Use an incremental run, or explicitly raise --max-candidates for a deliberate rebuild.',
          'EMIT_LIMIT_EXCEEDED',
        ),
      );
    }
  }

  return ok({ scope: opts.scope, tenantId: opts.tenantId, outDir: outDirAbs, wouldEmit, skipped });
}
