import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { checkoutEnvironment } from './git-environment.mjs';
import { installGitHooks } from './install-git-hooks.mjs';
import { readFileSync } from 'node:fs';
import { assertClean, assertUpdates, checks, runChecks } from './check-push.mjs';
const head = 'a'.repeat(40), old = 'b'.repeat(40);
test('required gates match existing CI commands and include the full test suite', () => {
  const workflow = readFileSync(new URL('../.github/workflows/_quality.yml', import.meta.url), 'utf8');
  for (const command of checks) assert.ok(workflow.includes(`run: ${command}\n`));
  assert.ok(checks.includes('pnpm test'));
  assert.ok(!checks.some(command => command.includes('test:unit')));
});
test('missing Docker fails before any test command, without unit-only fallback', () => {
  const calls = [];
  assert.throws(() => runChecks(command => { calls.push(command); return 1; }), /Docker is required/);
  assert.equal(calls.length, 1);
});
test('test failure blocks subsequent validation and never turns into success', () => {
  const calls = [];
  assert.throws(() => runChecks(command => { calls.push(command); return command === 'pnpm test' ? 1 : 0; }), /Check failed: pnpm test/);
  assert.ok(!calls.includes('node scripts/validate-docs.mjs'));
});
test('success runs every mandatory gate', () => {
  const calls = []; runChecks(command => { calls.push(command); return 0; });
  assert.deepEqual(calls.slice(1), checks);
});
test('another pushed commit cannot borrow HEAD results; deletions need no tests', () => {
  assert.equal(assertUpdates(`refs/heads/main ${head} refs/heads/main ${old}`, head), true);
  assert.throws(() => assertUpdates(`refs/heads/other ${old} refs/heads/other ${head}`, head), /another commit/);
  assert.equal(assertUpdates(`(delete) ${'0'.repeat(40)} refs/heads/old ${old}`, head), false);
  assert.equal(assertUpdates('', head), false);
});
test('dirty worktree and HEAD changes both block delivery', () => {
  assert.throws(() => assertClean(' M apps/api/src/app.ts', head, head), /uncommitted worktree/);
  assert.throws(() => assertClean('?? new-file.ts', head, head), /uncommitted worktree/);
  assert.throws(() => assertClean('', old, head), /HEAD changed/);
  assert.doesNotThrow(() => assertClean('', head, head));
});

test('a linked worktree hook cannot redirect child Git commands', () => {
  const inherited = {
    PATH: '/tools', GIT_DIR: '/project/.git/worktrees/test', GIT_WORK_TREE: '/project',
    GIT_COMMON_DIR: '/project/.git', GIT_INDEX_FILE: '/project/index',
    GIT_CONFIG_PARAMETERS: 'inherited', GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.bare', GIT_CONFIG_VALUE_0: 'true'
  };
  assert.deepEqual(checkoutEnvironment(inherited), { PATH: '/tools' });
  assert.equal(inherited.GIT_DIR, '/project/.git/worktrees/test');
});

// Exercise the installer without creating a repository or running any Git writes.
const root = resolve(import.meta.dirname, '..');
function installerFixture({ current = '', top = root } = {}) {
  const writes = [];
  function runGit(args, cwd) {
    assert.equal(cwd, root);
    switch (args.join(' ')) {
      case 'config --get core.hooksPath': return { status: current ? 0 : 1, stdout: current };
      case 'rev-parse --git-path hooks/pre-push': return { status: 0, stdout: '.git/hooks/pre-push' };
      case 'rev-parse --show-toplevel': return { status: 0, stdout: top };
      case 'config --local core.hooksPath .githooks':
        writes.push(args);
        return { status: 0 };
      default: assert.fail('Unexpected Git command');
    }
  }
  return { runGit, writes };
}

test('a default pre-push hook is resolved from the checkout and preserved', () => {
  const { runGit, writes } = installerFixture();
  assert.throws(() => installGitHooks(runGit, path => {
    assert.equal(path, resolve(root, '.git/hooks/pre-push'));
    return true;
  }), /Existing pre-push hook was not overwritten/);
  assert.deepEqual(writes, []);
});

test('custom hooks and a different repository root both prevent installation', () => {
  const custom = installerFixture({ current: 'user-hooks' });
  assert.throws(() => installGitHooks(custom.runGit), /Custom hooksPath/);
  assert.deepEqual(custom.writes, []);
  const foreign = installerFixture({ top: import.meta.dirname });
  assert.throws(() => installGitHooks(foreign.runGit, () => false), /outside this checkout/);
  assert.deepEqual(foreign.writes, []);
});

test('an unobstructed installation sets only the local hooks path', () => {
  const { runGit, writes } = installerFixture();
  installGitHooks(runGit, () => false);
  assert.deepEqual(writes, [['config', '--local', 'core.hooksPath', '.githooks']]);
});
