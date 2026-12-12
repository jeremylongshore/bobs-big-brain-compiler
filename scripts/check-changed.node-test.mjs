// Selection rules of scripts/check-changed.sh, exercised through --files so no
// git state or test run is involved. Run: node --test scripts/check-changed.node-test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function select(...files) {
  const run = spawnSync('bash', ['scripts/check-changed.sh', '--files', ...files], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.split('\n').map((l) => l.replace(/^check-changed: /, ''));
  const value = (label) =>
    lines
      .find((l) => l.startsWith(label))
      ?.slice(label.length)
      .trim();
  return {
    verdict: value('verdict:'),
    reason: value('reason:'),
    packages: (value('packages (changed + dependents):') ?? '').split(' ').filter(Boolean),
    tests: lines.filter((l) => l.startsWith('tests:')).map((l) => l.slice('tests:'.length).trim()),
  };
}

test('a leaf package change selects that package and the integration suite', () => {
  const s = select('packages/cli/src/index.ts');
  assert.equal(s.verdict, 'narrowed');
  assert.deepEqual(s.packages, ['packages/cli']);
  assert.ok(s.tests.includes('pnpm -s test:integration'));
});

test('a shared package change selects every package that depends on it', () => {
  const s = select('packages/types/src/index.ts');
  assert.equal(s.verdict, 'narrowed');
  for (const dependent of [
    'packages/types',
    'packages/kernel',
    'packages/compiler',
    'packages/cli',
  ]) {
    assert.ok(s.packages.includes(dependent), `${dependent} missing from ${s.packages}`);
  }
});

test('a lockfile change runs the full suite even beside a leaf change', () => {
  const s = select('packages/cli/src/index.ts', 'pnpm-lock.yaml');
  assert.equal(s.verdict, 'full');
  assert.match(s.reason, /pnpm-lock\.yaml can affect any test/);
  assert.deepEqual(s.tests, ['pnpm -s test']);
});

test('workflow, root test, hook and selector changes run the full suite', () => {
  for (const f of [
    '.github/workflows/ci.yml',
    'tests/integration/pipeline.test.ts',
    '.husky/pre-push',
    'scripts/check-changed.sh',
    'vitest.config.ts',
  ]) {
    assert.equal(select(f).verdict, 'full', f);
  }
});

test('a path outside every package runs the full suite', () => {
  const s = select('evals/faithfulness/faithfulness-floor.json');
  assert.equal(s.verdict, 'full');
  assert.match(s.reason, /outside every workspace package/);
});

test('a path in a package directory that has no package.json runs the full suite', () => {
  const s = select('packages/not-a-real-package/src/a.ts');
  assert.equal(s.verdict, 'full');
  assert.match(s.reason, /has no package\.json/);
});

test('a script runs the shell test beside it', () => {
  assert.deepEqual(select('scripts/eval/bbb-compile-faithfulness.sh').tests, [
    'bash scripts/eval/test-bbb-compile-faithfulness.sh',
  ]);
  assert.deepEqual(select('scripts/lint-forbidden-words.sh').tests, [
    'bash scripts/test-lint-forbidden-words.sh',
  ]);
});

test('a script with no test beside it runs the full suite', () => {
  const s = select('scripts/verify-npm-pack.sh');
  assert.equal(s.verdict, 'full');
  assert.match(s.reason, /has no test script beside it/);
});

test('root documentation alone needs no tests', () => {
  const s = select('README.md', '000-docs/008-AT-GLOS-glossary.md');
  assert.equal(s.verdict, 'none');
  assert.deepEqual(s.tests, []);
});

test('markdown inside a package is not ignored, because tests may read it', () => {
  const s = select('packages/kernel/README.md');
  assert.equal(s.verdict, 'narrowed');
  assert.ok(s.packages.includes('packages/kernel'));
});

test('an unknown argument is refused', () => {
  const run = spawnSync('bash', ['scripts/check-changed.sh', '--bogus'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(run.status, 2);
});
