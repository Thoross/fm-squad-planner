// `tsc` resolves the catalogue JSON but does not reliably place it in the
// build output, and the published package must ship the file itself — the
// server seeds its reference tables from it. Copy it explicitly so the build
// does not depend on that behaviour.
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const from = join(root, 'src', 'catalogue', 'fm26-roles.json');
const to = join(root, 'dist', 'catalogue', 'fm26-roles.json');

await mkdir(dirname(to), { recursive: true });
await copyFile(from, to);
console.log(`copied ${from} -> ${to}`);
