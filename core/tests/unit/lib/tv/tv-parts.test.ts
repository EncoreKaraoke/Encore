// ENC-TVF-008 (TV-13, TV-14, TV-18): the TV component variants' CSS passes the TV denylist, and the TV draws the
// server's QR from its own SVG string.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { qrSvg } from '$lib/server/tv/tv-snapshot';
import { qrOfSvg, withQuiet } from '$lib/tv/qr/tv-qr';

const CORE = join(import.meta.dir, '../../../..');
const PARTS = [
	'src/lib/tv/chips/TvChip.svelte',
	'src/lib/tv/chips/TvBubbles.svelte',
	'src/lib/tv/qr/TvQr.svelte',
	'src/lib/tv/qr/TvCorner.svelte',
	'src/lib/tv/lobby/LineCard.svelte',
	'src/lib/tv/signs/SignPlate.svelte',
	'src/lib/tv/signs/NeonWord.svelte',
	'src/lib/tv/notices/HostChip.svelte',
	'src/lib/tv/recap/RecapCard.svelte',
	'src/lib/tv/screens/T11SoFar.svelte',
	'src/lib/tv/screens/T15ShutOut.svelte',
	'src/lib/tv/screens/T16Offline.svelte',
	'src/lib/tv/screens/T14Words.svelte',
	'src/lib/tv/screens/T01Attract.svelte',
	'src/lib/tv/screens/T08Test.svelte',
	'src/lib/tv/screens/T09Phase.svelte',
	'src/lib/tv/screens/T10Featured.svelte',
	'src/lib/tv/screens/T12Finale.svelte',
	'src/lib/tv/recap/FinaleCard.svelte',
	'src/lib/tv/lobby/IdeaCard.svelte',
	'src/lib/tv/PhaseVeil.svelte'
];
let dir = '';
beforeAll(() => void (dir = mkdtempSync(join(tmpdir(), 'tv-parts-'))));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('TV-13, TV-14: every TV part’s <style> passes the TV CSS denylist (no blur, filter, or motion but transform/opacity)', () => {
	const tv: string[] = [];
	for (const p of PARTS) {
		const css = /<style>([\s\S]*)<\/style>/.exec(readFileSync(join(CORE, p), 'utf8'))?.[1];
		expect(css, p).toBeTruthy();
		const name = p.split('/').at(-1)!.replace('.svelte', '.css');
		// `:global(...)` is Svelte's, not CSS; the denylist reads the declarations.
		writeFileSync(join(dir, name), css!.replace(/:global\(([^)]*)\)/g, '$1'));
		tv.push('--tv', join(dir, name));
	}
	const r = spawnSync(process.execPath, [join(CORE, 'scripts/css-baseline.mjs'), '--dir', dir, ...tv], {
		cwd: dir,
		encoding: 'utf8',
		env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
	});
	expect(r.status, r.stdout + r.stderr).toBe(0);
});

test('TV-18: TvQr reads the server’s QR back into its viewBox and module path; anything else is no QR', () => {
	const svg = qrSvg('http://192.168.1.20:3000/?room=PINE42');
	const shape = qrOfSvg(svg)!;
	expect(shape.viewBox).toMatch(/^-4 -4 \d+ \d+$/);
	expect(svg).toContain(`d="${shape.d}"`);
	for (const bad of ['', '<svg/>', '<svg viewBox="0 0 1 1"><path d="M0 0L9 9"/></svg>', '<script>x</script>'])
		expect(qrOfSvg(bad), bad).toBeNull();
	// The corner plate keeps 2 of the 4 quiet modules; asking for more than the server drew changes nothing.
	const side = Number(shape.viewBox.split(' ')[2]);
	expect(withQuiet(shape, 2)).toEqual({ d: shape.d, viewBox: `-2 -2 ${side - 4} ${side - 4}` });
	expect(withQuiet(shape, 6)).toEqual(shape);
});
