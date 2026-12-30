import { execFileSync } from 'node:child_process';

/** Let subprocesses discover Git from their own cwd, even inside a linked worktree hook. */
export function checkoutEnvironment(source = process.env) {
  const names = execFileSync('git', ['rev-parse', '--local-env-vars'], {
    cwd: import.meta.dirname,
    encoding: 'utf8'
  }).trim().split(/\s+/);
  if (!names.includes('GIT_DIR')) throw new Error('Cannot isolate Git environment');
  const env = { ...source };
  for (const name of names) delete env[name];
  for (const name of Object.keys(env)) {
    if (/^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(name)) delete env[name];
  }
  return env;
}
