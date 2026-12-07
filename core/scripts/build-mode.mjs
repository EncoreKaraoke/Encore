// After `vite build`: fails when the client came out dev-compiled (#3571). Kit's `if (DEV)` blocks survive only in a
// dev build, and one of them carries this text, so any client file holding it means the build is not what ships.
// bun scripts/build-mode.mjs [--dir <client output>]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const DEV_ONLY = 'before router is initialized';
const at = process.argv.indexOf('--dir');
const dir = at > 0 ? process.argv[at + 1] : 'build/client';

if (!existsSync(dir)) {
	console.error(`build-mode: no ${dir}; run \`bun run build\` first`);
	process.exit(2);
}
const js = readdirSync(dir, { recursive: true, withFileTypes: true })
	.filter((e) => e.isFile() && e.name.endsWith('.js'))
	.map((e) => join(e.parentPath, e.name));
// No client JS at all is a broken build, not a prod one: nothing was checked.
if (!js.length) {
	console.error(`build-mode: no .js files under ${dir}; the client build is missing or broken`);
	process.exit(2);
}
const dev = js.filter((f) => readFileSync(f, 'utf8').includes(DEV_ONLY));
if (dev.length) {
	console.error(`build-mode: the client is a dev build ("${DEV_ONLY}" in ${relative(dir, dev[0])}). See #3571.`);
	process.exit(1);
}
