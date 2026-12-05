import { expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { at } from '$test';

// guard (#1309): the root layout imports no styles, so the phone tabs' dock CSS never reaches /tv. Every page then
// needs a layout that does: phone.css under (phone), next.css under /tv (no phone glow there, DS-23), screens.css
// everywhere else. A page with none ships unstyled.

const routes = at('src/routes');
const pages = readdirSync(routes, { recursive: true, encoding: 'utf8' })
	.filter((f) => f.endsWith('+page.svelte'))
	.map((f) => join(routes, f));

function styledBy(page: string): string | null {
	for (let dir = dirname(page); dir !== routes; dir = dirname(dir)) {
		const layout = join(dir, '+layout.svelte');
		if (!existsSync(layout)) continue;
		const text = readFileSync(layout, 'utf8');
		// The TV's is lib/tv/next.css since the TV switch (ENC-TVC-090).
		if (text.includes("import '$lib/tv/next.css';")) return 'tv';
		const imported = text.match(/import '[./]+\/(phone|tv|screens)\.css';/);
		if (imported) return imported[1]!;
	}
	return null;
}

test('the root layout imports no stylesheet', () => {
	expect(readFileSync(join(routes, '+layout.svelte'), 'utf8')).not.toMatch(/\.css'/);
});

test('each page gets phone.css, the TV stylesheet or screens.css from its surface layout', () => {
	expect(pages.length).toBeGreaterThan(10);
	for (const page of pages) {
		const rel = relative(routes, page);
		// (client) and (moment) are the redesigned phone (ENC-SHELL-001).
		const want = /^\((phone|client|moment)\)/.test(rel) ? 'phone' : rel.startsWith('tv/') ? 'tv' : 'screens';
		expect(styledBy(page), relative(routes, page)).toBe(want);
	}
});
