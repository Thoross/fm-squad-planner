// `tsc` resolves the catalogue JSON but does not reliably place it in the
// build output, and the published package must ship the files themselves — the
// server seeds its reference tables from them (roles, and `countries` from
// `nations.json`). Copy it explicitly so the build
// does not depend on that behaviour.
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
for (const file of ['fm26-roles.json', 'nations.json']) {
	const from = join(root, 'src', 'catalogue', file);
	const to = join(root, 'dist', 'catalogue', file);
	await mkdir(dirname(to), { recursive: true });
	await copyFile(from, to);
	console.log(`copied ${from} -> ${to}`);
}
