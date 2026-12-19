import { cp, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'android-res');
const target = path.join(root, 'android', 'app', 'src', 'main', 'res');
await access(path.join(target, 'values'), constants.F_OK);
await cp(source, target, { recursive: true, force: true });
console.log('Android launcher icons and adaptive icon resources copied.');
