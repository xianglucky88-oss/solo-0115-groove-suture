import { mkdir, cp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

for (const folder of ['src', 'web', 'tools']) {
  for (const file of readdirSync(folder, { recursive: true }).filter(name => name.endsWith('.js'))) {
    const result = spawnSync(process.execPath, ['--check', `${folder}/${file}`], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
await mkdir('dist', { recursive: true });
await Promise.all(['src', 'web'].map(async folder => {
  const target = `dist/${folder}`;
  await rm(target, { recursive: true, force: true });
  await cp(folder, target, { recursive: true });
}));
console.log('生产模块通过语法检查，已生成 dist/');
