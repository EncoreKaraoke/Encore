// ENC-FND-009 (04 §8-§9): scripts/tv-bundle.mjs run against a tiny built core, one per case.
import { afterEach, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { repoRoot } from '$test';

const SCRIPT = join(repoRoot, 'scripts/tv-bundle.mjs');
const NODES = '.svelte-kit/generated/client-optimized/nodes';
const node = (route: string) => `export { default as component } from "../../../../src/routes/${route}";`;
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A built core whose /tv page imports `src/lib/tv/a.ts` with `tvModule` as its body. */
function core(
	tvModule: string,
	{
		tvPageBytes = 'x',
		built = true,
		extra = {} as Record<string, string | Buffer>,
		manifest = {} as Record<string, object>
	} = {}
) {
	const root = mkdtempSync(join(tmpdir(), 'encore-tv-bundle-'));
	dirs.push(root);
	const files: Record<string, string | Buffer> = {
		'src/routes/+layout.svelte': '<slot />',
		'src/routes/tv/+page.svelte': "<script lang='ts'>\n\timport { a } from '$lib/tv/a';\n</script>\n{a}",
		'src/routes/(phone)/+page.svelte': "<script>\n\timport { toast } from 'svelte-sonner';\n</script>",
		'src/lib/tv/a.ts': tvModule,
		[`${NODES}/0.js`]: node('+layout.svelte'),
		[`${NODES}/1.js`]: node('tv/+page.svelte'),
		[`${NODES}/2.js`]: node('(phone)/+page.svelte'),
		'.svelte-kit/output/client/_app/immutable/entry/app.js': 'export const app = 1;',
		'.svelte-kit/output/client/_app/immutable/entry/start.js': 'export const start = 1;',
		'.svelte-kit/output/client/_app/immutable/nodes/0.js': 'export const layout = 1;',
		'.svelte-kit/output/client/_app/immutable/nodes/1.js': tvPageBytes,
		'.svelte-kit/output/client/_app/immutable/nodes/2.js': randomBytes(150_000),
		'.svelte-kit/output/client/_app/immutable/chunks/shared.js': 'export const shared = 1;',
		'.svelte-kit/output/client/_app/immutable/assets/0.css': 'body{margin:0}',
		...extra
	};
	if (built)
		files['.svelte-kit/output/client/.vite/manifest.json'] = JSON.stringify({
			'.svelte-kit/generated/client-optimized/app.js': {
				file: '_app/immutable/entry/app.js',
				name: 'entry/app',
				isEntry: true,
				imports: ['_shared.js']
			},
			'node_modules/@sveltejs/kit/src/runtime/client/entry.js': {
				file: '_app/immutable/entry/start.js',
				isEntry: true
			},
			[`${NODES}/0.js`]: { file: '_app/immutable/nodes/0.js', isEntry: true, css: ['_app/immutable/assets/0.css'] },
			[`${NODES}/1.js`]: { file: '_app/immutable/nodes/1.js', isEntry: true, imports: ['_shared.js'] },
			[`${NODES}/2.js`]: { file: '_app/immutable/nodes/2.js', isEntry: true },
			'_shared.js': { file: '_app/immutable/chunks/shared.js', name: 'shared' },
			...manifest
		});
	for (const [path, body] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), body);
	}
	return root;
}

/** Budgets on unless `on` is false, so the gate stays proved while it is off (#3143). */
function run(root: string, budgets?: string, on = true, summary = '') {
	const args = ['bun', SCRIPT, '--root', root, ...(budgets ? ['--budgets', budgets] : [])];
	const p = Bun.spawnSync(args, {
		env: { ...process.env, GITHUB_STEP_SUMMARY: summary, ENCORE_BUDGETS: on ? '1' : '' }
	});
	return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

const BUDGETS = JSON.parse(readFileSync(join(repoRoot, 'tv-budgets.json'), 'utf8')) as {
	bundle: Record<string, number>;
};
const kb = (n: number) => (n / 1000).toFixed(1);
/** tv-budgets.json with one `bundle` number changed: a seeded regression (ENC-TVP-012). */
function seeded(root: string, metric: string, value: number) {
	const file = join(root, 'tv-budgets.seeded.json');
	writeFileSync(file, JSON.stringify({ ...BUDGETS, bundle: { ...BUDGETS.bundle, [metric]: value } }));
	return file;
}

test('prints a per-module gzip table for the /tv route and passes under budget', () => {
	const r = run(core("import { mount } from 'svelte';\nexport const a = mount;"));
	expect(r.err).toBe('');
	expect(r.code).toBe(0);
	expect(r.out).toMatch(/^js +[\d.]+ +[\d.]+ {2}_app\/immutable\/nodes\/1\.js {2}\(src\/routes\/tv\/\+page/m);
	for (const file of ['entry/app.js', 'entry/start.js', 'nodes/0.js', 'chunks/shared.js', 'assets/0.css'])
		expect(r.out).toContain(`_app/immutable/${file}`);
	// The phone page's node is not the TV's, however big.
	expect(r.out).not.toContain('nodes/2.js');
	expect(r.out).toContain('tv-bundle: pass');
});

test.each(['svelte/transition', 'svelte/animate'])('TV-53: %s reached through a shared component fails', (name) => {
	const shared = 'src/lib/components/enc/Fade.svelte';
	const r = run(
		core("import Fade from '$lib/components/enc/Fade.svelte';\nexport const a = Fade;", {
			extra: { [shared]: `<script>\n\timport * as m from '${name}';\n</script>\n{m}` }
		})
	);
	expect(r.code).toBe(1);
	expect(r.err).toContain(
		`denylisted module ${name} (Svelte transitions (TV-53)) reached: src/routes/tv/+page.svelte -> src/lib/tv/a.ts -> ${shared} -> ${name}`
	);
});

test('a TV module importing svelte-sonner fails, naming the module and how the TV reaches it', () => {
	const r = run(core("import { toast } from 'svelte-sonner';\nexport const a = toast;"));
	expect(r.code).toBe(1);
	expect(r.err).toContain(
		'denylisted module svelte-sonner (svelte-sonner) reached: src/routes/tv/+page.svelte -> src/lib/tv/a.ts -> svelte-sonner'
	);
});

test('phone-only paths and the lucide barrel are caught; icons, types and lazy imports are not', () => {
	const caught = run(
		core(
			[
				"import * as Dialog from '$lib/components/ui/dialog';",
				"import { Button } from '$lib/components/ui/button/index.js';",
				"import { Plus } from '@lucide/svelte';",
				"import 'qrcode';",
				"export { sheet } from '../components/enc/sheet/Sheet.svelte';",
				'export const a = [Dialog, Button, Plus];'
			].join('\n'),
			{
				extra: {
					'src/lib/components/ui/dialog/index.ts': 'export const Root = 1;',
					'src/lib/components/ui/button/index.ts': 'export const Button = 1;',
					'src/lib/components/enc/sheet/Sheet.svelte': '<div></div>'
				}
			}
		)
	);
	expect(caught.code).toBe(1);
	expect(caught.err).toContain('src/lib/components/ui/dialog/index.ts (components/ui/**)');
	expect(caught.err).toContain('src/lib/components/ui/button/index.ts (components/ui/**)');
	expect(caught.err).toContain('src/lib/components/enc/sheet/Sheet.svelte (components/enc/sheet/**)');
	expect(caught.err).toContain('@lucide/svelte (@lucide/svelte barrel)');
	expect(caught.err).toContain('qrcode (qrcode)');

	const clean = run(
		core(
			[
				"import Plus from '@lucide/svelte/icons/plus';",
				"import type { toast } from 'svelte-sonner';",
				"import { type ToastT } from 'svelte-sonner';",
				"// import QRCode from 'qrcode';",
				"export const a = [Plus, () => import('qrcode')];",
				'export type T = typeof toast | ToastT;'
			].join('\n')
		)
	);
	expect(clean.err).toBe('');
	expect(clean.code).toBe(0);
});

test('DS-23: the phone glow.css reached through a CSS @import chain fails; the TV glow does not', () => {
	const css = {
		'src/tv.css': "/* @import './lib/design/glow.css'; is the phone's */\n@import './lib/tv/glow-tv.css';",
		'src/phone.css': "@import './app.css';\n@import url('./lib/design/glow.css');",
		'src/app.css': 'body{}',
		'src/lib/tv/glow-tv.css': '@utility glow-sm {}',
		'src/lib/design/glow.css': '@utility glow-sm {}'
	};
	const clean = run(core("import '../../tv.css';\nexport const a = 1;", { extra: css }));
	expect(clean.err).toBe('');
	expect(clean.code).toBe(0);

	const caught = run(core("import '../../phone.css';\nexport const a = 1;", { extra: css }));
	expect(caught.code).toBe(1);
	expect(caught.err).toContain(
		'denylisted module src/lib/design/glow.css (phone glow.css) reached: src/routes/tv/+page.svelte -> src/lib/tv/a.ts -> src/phone.css -> src/lib/design/glow.css'
	);
});

test('#1931: a piece of the phone catalogue (copy/phone/) reached from the TV fails', () => {
	const extra = { 'src/lib/copy/phone/room.ts': "export const room = { title: 'Room' };" };
	const caught = run(core("import { room } from '../copy/phone/room';\nexport const a = room;", { extra }));
	expect(caught.code).toBe(1);
	expect(caught.err).toContain(
		'denylisted module src/lib/copy/phone/room.ts (phone copy catalogue (copy/phone/**)) reached: src/routes/tv/+page.svelte -> src/lib/tv/a.ts -> src/lib/copy/phone/room.ts'
	);
});

test("D-48 (TV-65): a TV extra's render path reached statically fails; a dynamic import() passes", () => {
	const extra = { 'src/lib/tv/extras/beat-visualizer/VizCanvas.svelte': '<canvas></canvas>' };
	const caught = run(
		core("import VizCanvas from './extras/beat-visualizer/VizCanvas.svelte';\nexport const a = VizCanvas;", { extra })
	);
	expect(caught.code).toBe(1);
	expect(caught.err).toContain(
		'denylisted module src/lib/tv/extras/beat-visualizer/VizCanvas.svelte (src/lib/tv/extras/**) reached'
	);

	const lazy = run(core("export const a = () => import('./extras/beat-visualizer/VizCanvas.svelte');", { extra }));
	expect(lazy.err).toBe('');
	expect(lazy.code).toBe(0);
});

test("the contract barrel fails from the TV's own code; a contract file of its own passes", () => {
	const contract = {
		'src/lib/contract/index.ts': "export * from './roles';",
		'src/lib/contract/roles.ts': 'export const ROOM_CONTROLS = [];'
	};
	const barrel = run(core("export { ROOM_CONTROLS as a } from '$lib/contract';", { extra: contract }));
	expect(barrel.code).toBe(1);
	expect(barrel.err).toContain(
		'denylisted module src/lib/contract/index.ts (contract index) reached: src/routes/tv/+page.svelte ->'
	);

	const direct = run(core("export { ROOM_CONTROLS as a } from '$lib/contract/roles';", { extra: contract }));
	expect(direct.err).toBe('');
	expect(direct.code).toBe(0);
});

test("the phone party store fails through the root error page too, which loads on /tv; a phone path there doesn't", () => {
	// #4265: the error page's banner reached the store, made on import, onto the TV's boot.
	const errorPage = (imports: string) => ({
		extra: {
			'src/routes/+error.svelte': `<script>\n${imports}\n</script>`,
			'src/lib/client/X.svelte': "<script>\n\timport { party } from '$lib/party/store.svelte';\n</script>",
			'src/lib/client/Y.svelte': '<p></p>',
			'src/lib/party/store.svelte.ts': 'export const party = {};',
			[`${NODES}/3.js`]: node('+error.svelte'),
			'.svelte-kit/output/client/_app/immutable/nodes/3.js': 'export const error = 1;'
		},
		manifest: { [`${NODES}/3.js`]: { file: '_app/immutable/nodes/3.js', isEntry: true } }
	});
	const store = run(core('export const a = 1;', errorPage("\timport X from '$lib/client/X.svelte';")));
	expect(store.code).toBe(1);
	expect(store.err).toContain(
		'denylisted module src/lib/party/store.svelte.ts (phone party store) reached: src/routes/+error.svelte -> src/lib/client/X.svelte ->'
	);
	// DENY's phone paths are the error page's own on the phone's routes, so `src/lib/client/**` alone is no hit.
	const phone = run(core('export const a = 1;', errorPage("\timport Y from '$lib/client/Y.svelte';")));
	expect(phone.err).not.toContain('denylisted');
	expect(phone.code).toBe(0);
});

test("fails over tv-budgets.json's gz JS budget", () => {
	const js = BUDGETS.bundle.jsGzBytes!;
	const r = run(core('export const a = 1;', { tvPageBytes: randomBytes(js).toString('latin1') }));
	expect(r.code).toBe(1);
	expect(r.out).toContain(`budget < ${kb(js)} KB: OVER`);
	expect(r.err).toContain(`KB gz is over the ${kb(js)} KB budget`);
});

/** A WebP of `w` × `h` as far as its VP8X header goes (what Chromium writes for an image with alpha), then noise. */
function webp(w: number, h: number, bytes = 2_000): Buffer {
	const b = Buffer.concat([Buffer.alloc(30), randomBytes(bytes - 30)]);
	b.write('RIFF', 0, 'ascii');
	b.writeUInt32LE(bytes - 8, 4);
	b.write('WEBPVP8X', 8, 'ascii');
	b.writeUInt32LE(10, 16);
	b.writeUIntLE(w - 1, 24, 3);
	b.writeUIntLE(h - 1, 27, 3);
	return b;
}

test('seeded regressions: each bundle budget, tightened in a copy of tv-budgets.json, fails naming its metric', () => {
	const root = core('export const a = 1;', { extra: { 'static/tv/glow/atlas.webp': webp(320, 468) } });
	expect(run(root).code).toBe(0);
	expect(run(root).out).toMatch(/^glow atlas [\d.]+ KB, budget ≤ [\d.]+ KB: ok$/m);
	expect(run(root).out).toMatch(/^glow atlas 320 × 468 px, budget ≤ 1024 px a side: ok$/m);
	for (const [metric, kind, unit] of [
		['jsGzBytes', 'js', 'KB'],
		['cssGzBytes', 'css', 'KB'],
		['atlasBytes', 'glow atlas', 'KB'],
		['atlasMaxPx', 'glow atlas', 'px']
	] as const) {
		const r = run(root, seeded(root, metric, 1));
		const limit = unit === 'KB' ? '0\\.0 KB' : '1 px';
		expect(r.code, metric).toBe(1);
		expect(r.err, metric).toMatch(
			new RegExp(`tv-bundle: FAIL ${kind} [\\d.× ]+ ${unit}.* is over the ${limit} budget`)
		);
		// Budgets off (#3143): still printed as OVER, not failed.
		const off = run(root, seeded(root, metric, 1), false);
		expect(off.code, metric).toBe(0);
		expect(off.out, metric).toMatch(new RegExp(`^${kind}.* ${unit}.*: OVER$`, 'm'));
	}
});

test('DL-BLD-06: an atlas over 1024 px on one side fails, though its bytes are in budget', () => {
	const r = run(core('export const a = 1;', { extra: { 'static/tv/glow/atlas.webp': webp(1025, 64) } }));
	expect(r.code).toBe(1);
	expect(r.err).toContain('glow atlas 1025 × 64 px is over the 1024 px budget');
	expect(r.out).toMatch(/^glow atlas [\d.]+ KB, budget ≤ [\d.]+ KB: ok$/m);
});

test('CLAIM 13: the root error page and lazy chunks count against /tv; a TV extra and other routes do not', () => {
	const big = (n: number) => randomBytes(n);
	const out = '.svelte-kit/output/client/_app/immutable';
	const root = core('export const a = 1;', {
		extra: {
			// The error page draws the phone's moments elsewhere, so a phone path under it is not a denylist hit.
			'src/routes/+error.svelte': "<script>\n\timport X from '$lib/client/X.svelte';\n</script>",
			'src/lib/client/X.svelte': '<p></p>',
			[`${NODES}/3.js`]: node('+error.svelte'),
			[`${out}/nodes/3.js`]: 'export const error = 1;',
			[`${out}/chunks/heavy.js`]: big(40_000),
			[`${out}/chunks/lazy.js`]: big(30_000),
			[`${out}/chunks/extra.js`]: big(90_000)
		},
		manifest: {
			[`${NODES}/1.js`]: {
				file: '_app/immutable/nodes/1.js',
				isEntry: true,
				imports: ['_shared.js'],
				dynamicImports: ['src/lib/tv/lazy.ts', 'src/lib/tv/extras/x/X.svelte', `${NODES}/2.js`]
			},
			[`${NODES}/3.js`]: { file: '_app/immutable/nodes/3.js', isEntry: true, imports: ['_heavy.js'] },
			'_heavy.js': { file: '_app/immutable/chunks/heavy.js', name: 'heavy' },
			'src/lib/tv/lazy.ts': { file: '_app/immutable/chunks/lazy.js', src: 'src/lib/tv/lazy.ts', isDynamicEntry: true },
			'src/lib/tv/extras/x/X.svelte': {
				file: '_app/immutable/chunks/extra.js',
				src: 'src/lib/tv/extras/x/X.svelte',
				isDynamicEntry: true
			}
		}
	});
	const r = run(root);
	expect(r.out).toMatch(/heavy\.js {2}\(heavy; error page\)/);
	expect(r.out).toMatch(/lazy\.js {2}\(src\/lib\/tv\/lazy\.ts; lazy\)/);
	expect(r.out).toMatch(/extra\.js {2}\(src\/lib\/tv\/extras\/x\/X\.svelte; extra, not counted\)/);
	// The phone page's node (150 KB) is the entry's lazy route table, not /tv's.
	expect(r.out).not.toContain('nodes/2.js');
	// 40 + 30 KB of random bytes counted, the 90 KB extra not: the total is just over 70, under the 100 KB budget.
	expect(r.out).toMatch(/^js total (7\d|8\d)\.\d KB gz/m);
	expect(r.err).not.toContain('denylisted');
	expect(r.code).toBe(0);
});

test("#3799: a lazy screen's JS, and a chunk only it imports, are summed apart; its CSS and shared chunks count", () => {
	const out = '.svelte-kit/output/client/_app/immutable';
	const screen = 'src/lib/tv/lazy-screens.ts';
	const root = core('export const a = 1;', {
		extra: {
			'src/lib/tv/screens-load.svelte.ts': "const p = () => import('./lazy-screens');",
			[screen]: "export { default as T05Making } from './screens/T05Making.svelte';",
			[`${out}/chunks/t05.js`]: randomBytes(90_000),
			[`${out}/chunks/card.js`]: randomBytes(20_000),
			[`${out}/assets/t05.css`]: 'p{color:red}'
		},
		manifest: {
			[`${NODES}/1.js`]: {
				file: '_app/immutable/nodes/1.js',
				isEntry: true,
				imports: ['_shared.js'],
				dynamicImports: [screen]
			},
			[screen]: {
				file: '_app/immutable/chunks/t05.js',
				src: screen,
				isDynamicEntry: true,
				imports: ['_shared.js', '_card.js'],
				css: ['_app/immutable/assets/t05.css']
			},
			'_card.js': { file: '_app/immutable/chunks/card.js', name: 'card' }
		}
	});
	const r = run(root);
	expect(r.out).toMatch(/t05\.js {2}\(src\/lib\/tv\/lazy-screens\.ts; lazy screen, JS not counted\)/);
	expect(r.out).toMatch(/card\.js {2}\(card; lazy screen, JS not counted\)/);
	expect(r.out).toMatch(/^lazy screens' js 1\d\d\.\d KB gz, fetched after the first paint: not counted$/m);
	expect(r.out).toMatch(/^js everything \/tv loads \(counted \+ lazy screens\) 1\d\d\.\d KB gz$/m);
	// 110 KB of lazy screen JS, none of it counted; the shared chunk is the node's, so it stays counted.
	expect(r.out).toMatch(/^js total 0\.\d KB gz/m);
	expect(r.out).toMatch(/shared\.js {2}\(shared\)/);
	expect(r.out).toMatch(/^css total 0\.\d KB gz/m);
	expect(r.out).toContain('assets/t05.css');
	expect(r.code).toBe(0);
});

test('#3799: a lazy screen imported statically fails, naming the chain; one reached through import() passes', () => {
	const extra = {
		'src/lib/tv/screens-load.svelte.ts': "const p = () => import('./lazy-screens');",
		'src/lib/tv/lazy-screens.ts': "export { default as IntroColumn } from './screens/IntroColumn.svelte';",
		'src/lib/tv/screens/IntroColumn.svelte': '<p></p>'
	};
	const caught = run(
		core("import IntroColumn from './screens/IntroColumn.svelte';\nexport const a = IntroColumn;", { extra })
	);
	expect(caught.code).toBe(1);
	expect(caught.err).toContain(
		'denylisted module src/lib/tv/screens/IntroColumn.svelte (a lazy screen, statically imported (#3799)) reached: src/routes/tv/+page.svelte -> src/lib/tv/a.ts -> src/lib/tv/screens/IntroColumn.svelte'
	);
	const lazy = run(core("export const a = () => import('./lazy-screens');", { extra }));
	expect(lazy.err).toBe('');
	expect(lazy.code).toBe(0);
	// A helper the chunk also re-exports is not a screen: the boot path may share it.
	const helper = {
		...extra,
		'src/lib/tv/lazy-screens.ts': `${extra['src/lib/tv/lazy-screens.ts']}\nexport { fmt } from './fmt';`,
		'src/lib/tv/fmt.ts': 'export const fmt = 1;'
	};
	const shared = run(core("export { fmt as a } from './fmt';", { extra: helper }));
	expect(shared.err).toBe('');
	expect(shared.code).toBe(0);
});

const CSS = '.svelte-kit/output/client/_app/immutable/assets/0.css';

test('TV-72: the glow atlas is the one decorative image in the /tv CSS; a second one fails, budgets on or off', () => {
	const atlas = run(
		core('export const a = 1;', { extra: { [CSS]: '.g{background:url(../../../tv/glow/atlas.webp)}' } })
	);
	expect(atlas.code).toBe(0);
	expect(atlas.out).toContain('decorative images in the /tv CSS: tv/glow/atlas.webp: ok');
	const css = '.g{background:url(../../../tv/glow/atlas.webp)}.h{background-image:url("/tv/hero.png?v=1")}';
	for (const on of [true, false]) {
		const r = run(core('export const a = 1;', { extra: { [CSS]: css } }), undefined, on);
		expect(r.code).toBe(1);
		expect(r.err).toContain('decorative image tv/hero.png in the /tv CSS; the glow atlas is the only one');
	}
});

test('TV-72: an image-set() image with no url() fails', () => {
	const set = run(core('export const a = 1;', { extra: { [CSS]: ".h{background:image-set('hero.avif' 1x)}" } }));
	expect(set.code).toBe(1);
	expect(set.err).toContain('decorative image _app/immutable/assets/hero.avif in the /tv CSS');
});

test("TV-72: an image in a TV extra's own CSS fails, though the extra isn't counted for size", () => {
	const out = '.svelte-kit/output/client/_app/immutable';
	const extra = core('export const a = 1;', {
		extra: {
			[`${out}/chunks/extra.js`]: 'export const x = 1;',
			[`${out}/assets/extra.css`]: '.x{background:url(../../../tv/extras/spark.png)}'
		},
		manifest: {
			[`${NODES}/1.js`]: {
				file: '_app/immutable/nodes/1.js',
				isEntry: true,
				dynamicImports: ['src/lib/tv/extras/x/X.svelte']
			},
			'src/lib/tv/extras/x/X.svelte': {
				file: '_app/immutable/chunks/extra.js',
				src: 'src/lib/tv/extras/x/X.svelte',
				isDynamicEntry: true,
				css: ['_app/immutable/assets/extra.css']
			}
		}
	});
	const r = run(extra);
	expect(r.code).toBe(1);
	expect(r.err).toContain('decorative image tv/extras/spark.png in the /tv CSS');
});

test("ENC-TVP-003: the run summary has the size table and each verdict, budgets recorded while they're off", () => {
	const root = core('export const a = 1;', { extra: { 'static/tv/glow/atlas.webp': webp(320, 468) } });
	const summary = join(root, 'summary.md');
	expect(run(root, seeded(root, 'jsGzBytes', 1), false, summary).code).toBe(0);
	const md = readFileSync(summary, 'utf8');
	expect(md).toContain('| kind | gz KB | raw KB | file | source |');
	expect(md).toContain('`_app/immutable/nodes/1.js`');
	expect(md).toContain('Budgets are recorded, not failed');
	expect(md).toMatch(/^- js total [\d.]+ KB gz, budget < 0\.0 KB: OVER$/m);
	expect(md).toMatch(/^- glow atlas 320 × 468 px, budget ≤ 1024 px a side: ok$/m);
	expect(md).toContain('- decorative images in the /tv CSS: none: ok');
	expect(md).toContain('No failures.');
});

test('without a build it says so and exits 2', () => {
	const r = run(core('export const a = 1;', { built: false }));
	expect(r.code).toBe(2);
	expect(r.err).toContain('run `bun run build` first');
});
