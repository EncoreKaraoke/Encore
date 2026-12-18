// ENC-FND-006: the pinned prototype copy (QA-01 source), its loopback server (QA-02) and the font injector (QA-03).
import { describe, expect, test } from 'bun:test';
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appFonts, comparesPageCards, fontsFromCss, protoDrawerPart, runsOf, type Pair } from '../../parity/harness';
import { designRoot, serveDesign } from '../../parity/serve';

describe('the pinned prototype copy', () => {
	test('is at most 2 MB', () => {
		const bytes = readdirSync(designRoot, { recursive: true, encoding: 'utf8' })
			.map((f) => statSync(join(designRoot, f)))
			.filter((s) => s.isFile())
			.reduce((n, s) => n + s.size, 0);
		expect(bytes).toBeLessThanOrEqual(2 * 1024 * 1024);
	});

	test('SOURCE names the lean handoff, ui-lean-3 at 93b0ae0 (#3548), and the three copied paths', () => {
		const source = readFileSync(join(designRoot, 'SOURCE'), 'utf8');
		expect(source).toMatch(/^tag: ui-lean-3$/m);
		expect(source).toMatch(/^commit: 93b0ae0[0-9a-f]+$/m);
		expect(source).toMatch(/^paths: prototypes\/app prototypes\/style-guide tokens$/m);
		for (const p of ['prototypes/app/client/index.html', 'prototypes/style-guide/index.html', 'tokens/tokens.css'])
			expect(statSync(join(designRoot, p)).isFile()).toBe(true);
	});
});

describe('serveDesign', () => {
	const get = (path: string, method = 'GET') =>
		serveDesign(designRoot, new Request(`http://127.0.0.1${path}`, { method }));

	test('serves files and directory indexes', async () => {
		expect((await get('/SOURCE').text()).startsWith('repo:')).toBe(true);
		expect(await get('/prototypes/app/client/').text()).toContain('<title>');
	});

	test('redirects a directory without its slash, keeping the query', () => {
		const res = get('/prototypes/app/client?at=theo');
		expect(res.status).toBe(301);
		expect(res.headers.get('location')).toBe('http://127.0.0.1/prototypes/app/client/?at=theo');
	});

	test('never reads outside the copy', () => {
		for (const p of ['/%2e%2e/serve.ts', '/..%2f..%2fpackage.json', '/prototypes/%2e%2e/%2e%2e/%2e%2e/harness.ts'])
			expect(get(p).status).toBe(404);
		expect(get('/%E0%A4%A').status).toBe(400);
		expect(get('/nope.html').status).toBe(404);
	});

	test('does not follow a symlink out of the root', () => {
		const dir = mkdtempSync(join(tmpdir(), 'enc-serve-'));
		try {
			mkdirSync(join(dir, 'root'));
			writeFileSync(join(dir, 'secret'), 'x');
			symlinkSync(join(dir, 'secret'), join(dir, 'root', 'link'));
			expect(serveDesign(join(dir, 'root'), new Request('http://127.0.0.1/link')).status).toBe(404);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test('is read-only', () => {
		expect(get('/SOURCE', 'POST').status).toBe(405);
	});
});

describe('fontsFromCss', () => {
	test("inlines the app's @font-face files and takes its family tokens, last declaration winning", () => {
		const dir = mkdtempSync(join(tmpdir(), 'enc-fonts-'));
		try {
			writeFileSync(join(dir, 'sign.woff2'), 'FONT');
			const fonts = fontsFromCss(
				[
					{ path: join(dir, 'tokens.css'), css: ':root{--enc-font-family-sign: Old; --enc-font-family-body: OldBody}' },
					{
						path: join(dir, 'base.css'),
						css: `/* @font-face{font-family:Ghost} */
@font-face { font-family: 'Encore Sign'; src: url('./sign.woff2') format('woff2'); }
@font-face { font-family: 'Encore Sign Fallback'; src: local('Arial'); }
:root { --enc-font-family-sign: "Encore Sign", sans-serif; --enc-font-family-body: "Encore Body", sans-serif; }`
					}
				],
				dir
			);
			expect(fonts.sign).toBe('"Encore Sign", sans-serif');
			expect(fonts.body).toBe('"Encore Body", sans-serif');
			expect(fonts.faces).toContain(`url("data:font/woff2;base64,${Buffer.from('FONT').toString('base64')}")`);
			expect(fonts.faces).toContain("local('Arial')");
			expect(fonts.faces).not.toContain('Ghost');
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test('a missing font file throws rather than injecting nothing', () => {
		expect(() =>
			fontsFromCss([{ path: '/nowhere/a.css', css: "@font-face{src:url('gone.woff2')} body{font-family:x}" }])
		).toThrow();
	});

	test("today's app, with no family tokens, gives both roles its body stack", () => {
		const fonts = appFonts();
		expect(fonts.body.length).toBeGreaterThan(0);
		expect(fonts.sign.length).toBeGreaterThan(0);
	});
});

describe('runsOf: the panel-open axis and the matrix sizes (ENC-WIDE-007, WIDE.md)', () => {
	const pair: Pair = {
		screen: 'G-12',
		name: 'default',
		proto: 'prototypes/app/client/index.html#playlists',
		app: '/playlists?at=theo',
		viewports: ['p390', 't768', 'w1280'],
		mode: 'visual'
	};
	const runs = (axes?: Parameters<typeof runsOf>[1], matrix = false) =>
		runsOf(pair, axes, matrix).map((r) => `${r.vp}${r.panel ? ' panel' : ''}`);

	test('a screen with no axes runs once per viewport', () => {
		expect(runs(undefined)).toEqual(['p390', 't768', 'w1280']);
	});

	test("the panel axis adds a run at the pair's own viewports it lists, after the plain one", () => {
		expect(runs({ panel: ['w1280', 'w1440'] })).toEqual(['p390', 't768', 'w1280', 'w1280 panel']);
	});

	test('the panel runs only from 1024 px up, where the drawer is a side panel', () => {
		expect(runs({ panel: ['p390', 't768', 'w1280'] })).toEqual(['p390', 't768', 'w1280', 'w1280 panel']);
	});

	test('in the matrix a client pair also runs at 1024 and 1440, with their panel runs', () => {
		expect(runs({ panel: ['w1280', 'w1440'] }, true)).toEqual([
			'p390',
			't768',
			'w1280',
			'w1280 panel',
			'w1024',
			'w1440',
			'w1440 panel'
		]);
	});
});

describe('comparesPageCards', () => {
	test("the drawer's routes leave Discover's song cards to G-05; every other page compares its own", () => {
		for (const app of ['/line?at=theo', '/line?at=duet&state=before-fail', '/now?at=doors', '/line', '/now'])
			expect(comparesPageCards(app)).toBe(false);
		// G-15's sheet over Discover too.
		for (const app of ['/save/bohemian?at=theo', '/save/valerie']) expect(comparesPageCards(app)).toBe(false);
		for (const app of [
			'/?at=duet',
			'/turn?at=duet',
			'/room/host?at=arrive',
			'/lines',
			'/nowhere',
			'/song/now',
			'/saved'
		])
			expect(comparesPageCards(app)).toBe(true);
		expect(comparesPageCards(null)).toBe(false);
		// G-25's Pick another song: from /turn to Discover, whose cards G-05 compares.
		expect(comparesPageCards('/turn?at=theo&state=failed', 'pick-another')).toBe(false);
	});
});

describe('protoDrawerPart', () => {
	test('the drawer opened at the line or your songs scrolls to your row again; other parts and pages do not', () => {
		const p = 'http://127.0.0.1:1/prototypes/app/client/index.html';
		expect(protoDrawerPart(`${p}?at=late#now/line`)).toBe('line');
		expect(protoDrawerPart(`${p}#now/songs`)).toBe('songs');
		for (const h of ['#now/now', '#now/line/x', '#line', '#discover', ''])
			expect(protoDrawerPart(`${p}?at=late${h}`)).toBeNull();
	});
});
