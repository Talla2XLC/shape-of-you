import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkoutEnvironment } from './git-environment.mjs';

const root = resolve(import.meta.dirname, '..');

/** Install only in the script's checkout. Refuse an existing custom hook before writing config. */
export function installGitHooks(runGit, exists = existsSync) {
  const query = runGit(['config', '--get', 'core.hooksPath'], root);
  if (query.status !== 0 && query.status !== 1) throw new Error('Cannot read Git hooks configuration');
  const current = query.stdout.trim();
  if (current && current !== '.githooks') throw new Error('Custom hooksPath exists; it was not overwritten.');
  const defaultHook = runGit(['rev-parse', '--git-path', 'hooks/pre-push'], root);
  if (defaultHook.status !== 0 || !defaultHook.stdout.trim()) throw new Error('Cannot find default Git hook');
  if (!current && exists(resolve(root, defaultHook.stdout.trim()))) {
    throw new Error('Existing pre-push hook was not overwritten.');
  }
  if (!(statSync(resolve(root, '.githooks/pre-push')).mode & 0o111)) throw new Error('Tracked hook must be executable');
  const top = runGit(['rev-parse', '--show-toplevel'], root);
  if (top.status !== 0 || !top.stdout.trim() || realpathSync(top.stdout.trim()) !== realpathSync(root)) {
    throw new Error('Cannot install hooks outside this checkout');
  }
  const result = runGit(['config', '--local', 'core.hooksPath', '.githooks'], root);
  if (result.status !== 0) throw new Error('Cannot install local Git hooks');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = checkoutEnvironment();
  installGitHooks((args, cwd) => spawnSync('git', args, { cwd, env, encoding: 'utf8' }));
  process.stdout.write('Installed local pre-push checks. No push was performed.\n');
}
