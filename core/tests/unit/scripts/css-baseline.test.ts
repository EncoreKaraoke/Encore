// ENC-FND-010: scripts/css-baseline.mjs, the CSS Chrome 111 and TV CSS denylist report (04 §9; DS-15, TV-13, TV-14).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(import.meta.dir, '../../../scripts/css-baseline.mjs');
let root = '';

beforeAll(() => void (root = mkdtempSync(join(tmpdir(), 'css-baseline-'))));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Runs the report over a client dir holding `files`, with `tv` passed as the /tv CSS. */
function run(files: Record<string, string>, tv: string[] = [], extra: string[] = []) {
	const dir = mkdtempSync(join(root, 'client-'));
	for (const [name, css] of Object.entries(files)) writeFileSync(join(dir, name), css);
	const args = [script, '--dir', dir, ...tv.flatMap((f) => ['--tv', join(dir, f)]), ...extra];
	const r = spawnSync(process.execPath, args, {
		cwd: dir,
		encoding: 'utf8',
		env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
	});
	return { status: r.status, out: r.stdout + r.stderr };
}

const CLEAN = '.a{color:red}\n.b{opacity:.5;transition:opacity .2s ease,transform .2s}\n';

test('clean CSS passes both checks', () => {
	const r = run({ 'a.css': CLEAN }, ['a.css']);
	expect(r.out).toContain('CSS Chrome 111 (04 §9): 0 finding(s) in 1 file(s)');
	expect(r.out).toContain('TV CSS denylist (04 §9, TV-13/TV-14): 0 finding(s) in 1 /tv file(s)');
	expect(r.status).toBe(0);
});

test('@starting-style fails with its file and line', () => {
	const r = run({ 'pop.css': '.a{color:red}\n.b{opacity:1}\n@starting-style{.b{opacity:0}}\n' });
	expect(r.out).toContain('pop.css:3:1  @starting-style');
	expect(r.status).toBe(1);
});

test('the other unlowerable features, nesting included, are each named', () => {
	const r = run({
		'x.css': [
			'.a{field-sizing:content}',
			'.b{anchor-name:--x;position-anchor:--x}',
			'@scope (.c){p{color:red}}',
			'.d{color:light-dark(#000,#fff)}',
			'.e{color:oklch(from red l c h)}',
			'@container style(--x: 1){.f{color:red}}',
			'.g{interpolate-size:allow-keywords}',
			'.h{&:hover{color:red}}'
		].join('\n')
	});
	for (const rule of ['field-sizing', 'anchor-name', 'position-anchor', '@scope', 'light-dark()', 'relative colour'])
		expect(r.out).toContain(`  ${rule}  `);
	for (const rule of ['@container style()', 'interpolate-size', 'nested &']) expect(r.out).toContain(`  ${rule}  `);
	expect(r.status).toBe(1);
});

test('no false hit from an escaped &, a string, a comment or an @supports test', () => {
	const css = [
		'.\\[\\&_a\\]\\:underline a{text-decoration-line:underline}',
		'.q:after{content:"@starting-style & light-dark("}',
		'/* field-sizing: content; & */',
		'@supports (color:rgb(from red r g b)){.r{color:red}}'
	].join('\n');
	const r = run({ 'ok.css': css });
	expect(r.out).toContain('0 finding(s) in 1 file(s)');
});

test('syntax Lightning CSS lowers for Chrome 111 is reported as reaching the build un-lowered', () => {
	const r = run({ 'm.css': '.a{color:red}\n.c:dir(rtl){left:0}\n' });
	expect(r.out).toContain('m.css:2:1  not lowered  .c:dir(rtl)');
	expect(r.out).toContain('1 finding(s) in 1 file(s)');
	expect(r.status).toBe(1);
});

test('CSS the build already lowered is clean: prefixes, split shorthands and dropped prefixes are no findings', () => {
	// The #2195 review's repro, copied as-is from a Chrome 111 build.
	const lowered =
		'@supports (animation-timeline:scroll()){.scroller{-webkit-mask-image:linear-gradient(to left, transparent, #000 var(--edge));-webkit-mask-image:linear-gradient(to left, transparent, #000 var(--edge));mask-image:linear-gradient(to left, transparent, #000 var(--edge));background:0 0;animation:linear both edge;animation-timeline:scroll(self inline)}}\n';
	const r = run({
		'lowered.css': lowered,
		'p.css': '.a{transition-property:opacity,-webkit-backdrop-filter,backdrop-filter}\n'
	});
	expect(r.out).toContain('0 finding(s) in 2 file(s)');
	expect(r.status).toBe(0);
});

test('a TV chunk with backdrop-filter fails the denylist; the same file off the TV passes', () => {
	const css = '.a{color:red}\n.scrim{backdrop-filter:blur(6px)}\n';
	const tv = run({ 'tv.css': css }, ['tv.css']);
	expect(tv.out).toContain('tv.css:2:8  backdrop-filter  backdrop-filter:blur(6px)');
	expect(tv.status).toBe(1);
	expect(run({ 'phone.css': css }).status).toBe(0);
});

test('the TV denylist: filter, blurred shadows and motion of anything but transform/opacity', () => {
	const css = [
		'.a{filter:drop-shadow(0 0 4px red)}',
		'.b{box-shadow:0 0 0 2px red,0 4px 12px #0008}',
		'.c{--tw-shadow:0 1px 3px 0 var(--tw-shadow-color,#0001)}',
		'.d{transition:color .2s}',
		'.e{transition-property:all}',
		'@keyframes glow{from{opacity:0;background-color:red}to{opacity:1}}'
	].join('\n');
	const r = run({ 'tv.css': css }, ['tv.css']);
	expect(r.out).toContain('tv.css:1:4  filter');
	expect(r.out).toContain('tv.css:2:4  blurred box-shadow');
	expect(r.out).toContain('tv.css:3:4  blurred box-shadow');
	expect(r.out).toContain('tv.css:4:4  transition of color');
	expect(r.out).toContain('tv.css:5:4  transition of all');
	expect(r.out).toContain('tv.css:6:1  animation of background-color  @keyframes glow');
	expect(r.out).toContain('6 finding(s) in 1 /tv file(s)');
});

// ENC-TVP-004 (04 §9, TV-75, TV-76, DL-BLD-45): the rest of the denylist, each with its fixture.
test('the TV denylist: transition all, masks, clipped text, held animation ends, stroke with shadow, lyric shadows', () => {
	const css = [
		'.a{transition:all .3s}',
		'.b{-webkit-mask-image:url(m.svg)}',
		'.c{-webkit-background-clip:text;background-clip:text}',
		'.d{animation:in .2s ease-out both}',
		'.e{animation-fill-mode:forwards}',
		'.sign{-webkit-text-stroke:2px #f0f;text-shadow:0 0 4px #f0f}',
		'.lyrics .line{text-shadow:0 2px 0 #000}'
	].join('\n');
	const r = run({ 'tv.css': css }, ['tv.css'], ['--css111']);
	expect(r.out).toContain('tv.css:1:4  transition of all');
	expect(r.out).toContain('tv.css:2:4  mask-image');
	expect(r.out).toContain('tv.css:3:4  background-clip: text');
	expect(r.out).toContain('tv.css:3:33  background-clip: text');
	expect(r.out).toContain('tv.css:4:4  animation-fill-mode both/forwards');
	expect(r.out).toContain('tv.css:5:4  animation-fill-mode both/forwards');
	expect(r.out).toContain('tv.css:6:1  text stroke with text shadow (TV-75)  .sign');
	expect(r.out).toContain('tv.css:7:1  text-shadow on a lyric selector  .lyrics .line');
	expect(r.out).toContain('8 finding(s) in 1 /tv file(s), 8 failing');
	expect(r.status).toBe(1);
	// A stroke alone, a shadow off the lyrics, a mask of none and a fade with no held end (even one whose
	// keyframes' name holds the word) are allowed.
	const ok = [
		'.sign{-webkit-text-stroke:2px #f0f;text-shadow:none}',
		'.title{text-shadow:0 0 2px #f0f}',
		'.m{mask-image:none}',
		'.f{animation:in .2s ease-out}',
		'.g{animation:slide-forwards .2s ease-out, both-in .2s}'
	].join('\n');
	expect(run({ 'tv.css': ok }, ['tv.css'], ['--css111']).out).toContain('0 finding(s) in 1 /tv file(s)');
});

test('the TV denylist: a radial, linear, conic or repeating gradient in any property (RoT §3.2.3)', () => {
	const css = [
		'.a{background:radial-gradient(closest-side,red,transparent)}',
		'.b{mask-image:linear-gradient(to left,transparent,#000)}',
		'.c{background-image:conic-gradient(red,blue)}',
		'.d{--halo:repeating-linear-gradient(90deg,red 0 2px,blue 2px 4px)}',
		'.e{background:url(a.png),RADIAL-GRADIENT(red,blue)}'
	].join('\n');
	const r = run({ 'tv.css': css }, ['tv.css']);
	expect(r.out).toContain('tv.css:1:4  radial-gradient');
	expect(r.out).toContain('tv.css:2:4  linear-gradient');
	expect(r.out).toContain('tv.css:3:4  conic-gradient');
	expect(r.out).toContain('tv.css:4:4  linear-gradient');
	expect(r.out).toContain('tv.css:5:4  radial-gradient');
	// The mask is a finding of its own as well (ENC-TVP-004).
	expect(r.out).toContain('tv.css:2:4  mask-image');
	expect(r.out).toContain('6 finding(s) in 1 /tv file(s)');
	// Off the TV, a gradient is no finding; nor is the word in a string or a comment.
	expect(run({ 'phone.css': css }).status).toBe(0);
	const quiet = run({ 'tv.css': '.q:after{content:"linear-gradient(x)"}\n/* radial-gradient( */\n' }, ['tv.css']);
	expect(quiet.out).toContain('0 finding(s) in 1 /tv file(s)');
});

test('the TV allows a ring, filter:none, and transform/opacity motion', () => {
	const css = [
		'.a{box-shadow:0 0 0 3px var(--ring),inset 0 0 0 1px #fff}',
		'.b{filter:none;transition:transform .2s,opacity .2s;animation:spin 1s linear infinite}',
		'@keyframes spin{to{transform:rotate(1turn)}}'
	].join('\n');
	const r = run({ 'tv.css': css }, ['tv.css']);
	expect(r.out).toContain('0 finding(s) in 1 /tv file(s)');
});

// ENC-QA-030, ENC-TVP-012: the `gates` leg runs the report with --css111.
test('--css111: a TV denylist finding fails it, naming the rule; linear and conic gradients are printed only', () => {
	const blur = '.a{color:red}\n.scrim{backdrop-filter:blur(6px)}\n';
	const r = run({ 'tv.css': blur }, ['tv.css'], ['--css111']);
	expect(r.out).toContain('1 finding(s) in 1 /tv file(s), 1 failing');
	expect(r.out).toMatch(/backdrop-filter .*\[FAIL\]/);
	expect(r.status).toBe(1);
	const linear = run({ 'tv.css': '.bar{background:linear-gradient(to top,red,blue)}\n' }, ['tv.css'], ['--css111']);
	expect(linear.out).toMatch(/linear-gradient .*\[printed\]/);
	expect(linear.status).toBe(0);
	const both = run({ 'tv.css': `${CLEAN}@starting-style{.a{color:blue}}\n` }, ['tv.css'], ['--css111']);
	expect(both.out).toContain('@starting-style');
	expect(both.status).toBe(1);
});

test("--css111: /tv's own CSS and the shared root's are gated, found from the build's nodes", () => {
	const base = mkdtempSync(join(root, 'built-'));
	const client = join(base, 'output/client');
	const nodes = join(base, 'generated/client-optimized/nodes');
	const files: Record<string, string> = {
		[join(nodes, '0.js')]: 'export { default } from "../../../../src/routes/+layout.svelte";',
		[join(nodes, '1.js')]: 'export { default } from "../../../../src/routes/tv/+page.svelte";',
		[join(nodes, '2.js')]: 'export { default } from "../../../../src/routes/tv/+layout.svelte";',
		[join(client, 'page.css')]: CLEAN,
		[join(client, 'next.css')]: CLEAN,
		[join(client, 'root.css')]: CLEAN
	};
	const key = (n: number) => `.svelte-kit/generated/client-optimized/nodes/${n}.js`;
	const manifest = {
		[key(0)]: { file: 'n0.js', css: ['root.css'] },
		[key(1)]: { file: 'n1.js', css: ['page.css'] },
		[key(2)]: { file: 'n2.js', css: ['next.css'] }
	};
	files[join(client, '.vite/manifest.json')] = JSON.stringify(manifest);
	const write = () => {
		for (const [path, body] of Object.entries(files)) {
			mkdirSync(join(path, '..'), { recursive: true });
			writeFileSync(path, body);
		}
	};
	const report = () => {
		write();
		const r = spawnSync(process.execPath, [script, '--dir', client, '--css111', '--src', base], {
			cwd: base,
			encoding: 'utf8',
			env: { ...process.env, GITHUB_STEP_SUMMARY: '' }
		});
		return { status: r.status, out: r.stdout + r.stderr };
	};
	const clean = report();
	expect(clean.out).toContain('0 finding(s) in 3 /tv file(s), 0 failing');
	expect(clean.status).toBe(0);
	files[join(client, 'next.css')] = '.n{backdrop-filter:blur(6px)}\n';
	const next = report();
	expect(next.out).toMatch(/next\.css.*backdrop-filter .*\[FAIL\]/);
	expect(next.status).toBe(1);
});

test('field-sizing has no exception left: the old SettingsScope select fails like any other (#2177)', () => {
	// SettingsScope.svelte went with /settings/server, so its compiled selector is no longer excepted.
	const old = '.panel.svelte-1u1do9x .pick [data-slot=native-select]{field-sizing:content;border-color:transparent}\n';
	for (const css of [old, '[data-ui=enc] .field{field-sizing:content}\n']) {
		const r = run({ 'x.css': css }, [], ['--css111']);
		expect(r.out, css).toContain('1 finding(s) in 1 file(s)');
		expect(r.out, css).toContain('  field-sizing  ');
		expect(r.out, css).not.toContain('excepted');
		expect(r.status, css).toBe(1);
	}
});

test('RoT §3.2.3: a radial-gradient in TV code fails even with --css111; comments and linear ones do not', () => {
	const src = mkdtempSync(join(root, 'src-'));
	const put = (path: string, body: string) => {
		mkdirSync(join(src, path, '..'), { recursive: true });
		writeFileSync(join(src, path), body);
	};
	put(
		'src/lib/tv/behind.ts',
		"// no radial-gradient( here\nexport const w = 'linear-gradient(20deg, red, transparent)';\n"
	);
	put('src/routes/tv/+page.svelte', '<!-- radial-gradient( was the old look -->\n<p></p>');
	const clean = run({ 'a.css': CLEAN }, ['a.css'], ['--css111', '--src', src]);
	expect(clean.out).toContain('TV code (RoT §3.2.3, TV-54): 0 radial-gradient(s)');
	expect(clean.status).toBe(0);

	// An inline style string, as #2896's first Song colours wash was.
	put(
		'src/lib/tv/stage/Wash.svelte',
		'<script>\n\tconst bg = `radial-gradient(90% 80% at 12% 100%, red, transparent)`;\n</script>'
	);
	const caught = run({ 'a.css': CLEAN }, ['a.css'], ['--css111', '--src', src]);
	expect(caught.out).toContain('1 radial-gradient(s)');
	expect(caught.out).toMatch(/src\/lib\/tv\/stage\/Wash\.svelte:2:\d+ {2}radial-gradient in TV code/);
	expect(caught.status).toBe(1);
});

test('without a build it says so', () => {
	const r = spawnSync(process.execPath, [script, '--dir', join(root, 'nope')], { encoding: 'utf8' });
	expect(r.stderr).toContain('run `bun run build` first');
	expect(r.status).toBe(2);
});
