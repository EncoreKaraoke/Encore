import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { at, read, stripComments } from '$test';

// #5465: bits-ui is read only through the ui/ kit, so its upgrades and patches land in one place.
const KIT = 'lib/components/ui/';

test('bits-ui is imported only inside the ui/ kit', () => {
	const outside = readdirSync(at('src'), { recursive: true, encoding: 'utf8' })
		.map((f) => f.replaceAll('\\', '/'))
		.filter((f) => /\.(svelte|ts|js)$/.test(f) && !f.startsWith(KIT))
		.filter((f) => /from\s+['"]bits-ui['"]/.test(stripComments(read(`src/${f}`), { markup: true, drop: true })));
	expect(outside).toEqual([]);
});
