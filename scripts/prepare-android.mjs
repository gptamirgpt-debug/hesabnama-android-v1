import { access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawnSync } from 'node:child_process';

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

try {
  await access(new URL('../android/app/src/main/res', import.meta.url), constants.F_OK);
} catch {
  run('npx', ['cap', 'add', 'android']);
}
run('npx', ['cap', 'sync', 'android']);
run('node', ['scripts/copy-android-res.mjs']);
