// ENC-TVX-005 (D-48, AR-47): the TV reads only its effective extras map. No TV source names the catalogue, a
// switch's `enabled`, the admin channel's frame, or any other place a flag could come from.
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { at } from '$test';

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? files(p) : /\.(ts|svelte)$/.test(f) ? [p] : [];
	});
}

test('no TV source reads the catalogue, enabled, the admin frame, storage or a query string for an extra', () => {
	const tv = files(at('src/lib/tv'));
	expect(tv.length).toBeGreaterThan(0);
	for (const f of tv) {
		const src = readFileSync(f, 'utf8');
		expect(src, f).not.toMatch(
			/\bTvExtraDef\b|\bTvExtraState\b|TV_EXTRA_DEFS|admin\.tv-extras|\/api\/admin\/tv-extras/
		);
		if (/extras/i.test(src)) expect(src, f).not.toMatch(/localStorage|searchParams\.get\(['"]extras/);
	}
});
