import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const vitest = join(packageRoot, 'node_modules/vitest/vitest.mjs');
// This suite runs `git init` on a scratch directory.
const gitUsingSuite = 'src/commands/maintain.test.ts';

/** The caller's environment without any git variable, for this test's own git calls. */
function unbound(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
}

describe('inherited git repository binding', () => {
  it('a suite started with a hook-style git binding leaves the bound repository untouched', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'ico-git-binding-'));
    try {
      const bound = join(scratch, 'bound');
      const git = (...args: string[]): string =>
        execFileSync(
          'git',
          ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args],
          { cwd: scratch, env: unbound(), encoding: 'utf8' },
        ).trim();
      git('init', '-q', '-b', 'main', bound);
      git('-C', bound, 'commit', '-q', '--allow-empty', '-m', 'bound repository');
      const state = (): { config: string; refs: string; head: string; status: string } => ({
        config: readFileSync(join(bound, '.git/config'), 'utf8'),
        refs: git('-C', bound, 'for-each-ref'),
        head: git('-C', bound, 'rev-parse', 'HEAD'),
        status: git('-C', bound, 'status', '--porcelain'),
      });
      const before = state();

      // What git exports to a hook, most visibly in a linked worktree.
      const result = spawnSync(process.execPath, [vitest, 'run', gitUsingSuite], {
        cwd: packageRoot,
        encoding: 'utf8',
        timeout: 120_000,
        env: {
          ...unbound(),
          GIT_DIR: join(bound, '.git'),
          GIT_WORK_TREE: bound,
          GIT_INDEX_FILE: join(bound, '.git/index'),
          GIT_PREFIX: '',
        },
      });

      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(state()).toEqual(before);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 150_000);
});
