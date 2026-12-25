// ENC-FND-001 (DS-09): the design tokens copied from EncoreUI-Assets, and `bun run tokens`; ENC-DS-001's §2.5 additions.
import { test, expect } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CORE = resolve(import.meta.dir, '../../..');
const TOKENS = join(CORE, 'design/tokens');
const CSS = join(CORE, 'src/lib/design/tokens.css');
const run = (args: string[]) => Bun.spawnSync([process.execPath, ...args], { cwd: CORE });

test('DS-09: bun run tokens exits 0 and writes tokens.css with a GENERATED do-not-edit header', () => {
	const committed = readFileSync(CSS, 'utf8');
	const build = run(['run', 'tokens']);
	expect(build.exitCode).toBe(0);
	const written = readFileSync(CSS, 'utf8');
	expect(written.split('\n').slice(0, 2).join(' ')).toMatch(/GENERATED .* Do not edit/);
	// The committed file is exactly what the build makes, so it is never stale.
	expect(written).toBe(committed);
});

test('DS-09: check.mjs passes (aliases resolve, semantic tokens described, tokens.css current)', () => {
	const check = run(['design/tokens/check.mjs']);
	expect(check.stderr.toString()).toBe('');
	expect(check.exitCode).toBe(0);
});

// The verbatim design-repo copy at the same tag (tests/parity/design, pinned by check-handoff).
const COPIED = join(CORE, 'tests/parity/design/tokens/tokens.json');

test('SOURCE names ui-polish-3 and f918b26, and its sha is the copied file', () => {
	const source = readFileSync(join(TOKENS, 'SOURCE'), 'utf8');
	expect(source).toMatch(/^tag: ui-polish-3$/m);
	expect(source).toMatch(/^commit: f918b26/m);
	const sha = createHash('sha256').update(readFileSync(COPIED)).digest('hex');
	expect(sha).toBe('1a50a97fe7beff29325e41c55baca426c3af5fcf251a9062eff9170e36362958');
	expect(source).toContain(`tokens.json sha256: ${sha}`);
});

// ENC-DS-001: 02 §2.5's additions are the only change to the copy; every copied token keeps its value.
const ADDED_2_5 = [
	'color.surface.shimmer',
	'color.accent.focus-tv',
	'size.tv-safe-x',
	'size.tv-safe-y',
	'size.tv-bubble',
	'size.tv-qr-corner',
	'breakpoint.admin',
	'border.tv.hairline',
	'border.tv.tube',
	'border.tv.tube-pressed',
	'border.tv.focus-offset',
	'radius.tv.row',
	'radius.tv.sm',
	'radius.tv.xs',
	'radius.tv.pill',
	'font.size.phone.page',
	...['sign', 'lyric', 'lyric-dim', 'heading', 'name', 'body', 'secondary'].map((n) => `font.size.tv960.${n}`),
	'motion.duration.toast-expired',
	'motion.duration.tv-max',
	'motion.duration.phone-max',
	// 02 names these loops; C14 and C16 used literals until they landed.
	'motion.duration.shimmer',
	'motion.duration.spin',
	'motion.coalesce'
];

// #3596 (SC 1.4.11): no copied line reached 3:1, so a control's own edge has a token of its own.
const ADDED_3596 = ['color.line.3', 'color.border.control'];

// TV-77 (DL-BLD-174, DL-BLD-180, #5501): the sung lyric fill's lighter steps clear 4.5 : 1 on the lyric stage.
const ADDED_TV77 = ['color.neon.pink.lyric', 'color.hue.tomato-lyric', 'color.text.sung', 'color.text.sung-7'];

// #5851 phase 1: the roles that replace raw values in shared parts and admin, each at the value it replaces. They go
// upstream with phase 0's Assets sync.
const ADDED_5851 = [
	'color.text.dimmed-primary',
	'color.text.dimmed-secondary',
	...['sign', 'compact', 'hint'].map((n) => `font.line-height.${n}`),
	...['busy', 'dim', 'toast-fade'].map((n) => `motion.duration.${n}`),
	...['disabled', 'muted', 'dim', 'fill'].map((n) => `opacity.${n}`)
];

// #5851 phase 1, the phone: the same, for the phone's own screens. They go upstream in their own Assets sync.
const ADDED_5851_PHONE = [
	'color.surface.tv-frame',
	...['numeral', 'moment', 'label', 'chip'].map((n) => `font.line-height.${n}`),
	'font.tracking.code',
	'font.ratio.ordinal',
	'motion.duration.shame',
	...['faint', 'beat'].map((n) => `opacity.${n}`)
];

// #5851 phase 1, the TV: the same, for the TV's screens, in one more Assets sync.
const ADDED_5851_TV = [
	...['tv-name', 'tv-body'].map((n) => `font.line-height.${n}`),
	'font.size.tv960.icon',
	'glow.blur.tv-text',
	'motion.easing.beat',
	'opacity.away'
];

// ENC-NGF-002 (AT-F-03): the next-gen GAP-1..12 patch, taken whole from EncoreUI-Assets' nextgen tokens.json.
const SLOTS = Array.from({ length: 10 }, (_, i) => i + 1);
const ADDED_NGF_002 = [
	'color.ink.mine',
	'color.surface.mine',
	...SLOTS.map((n) => `color.alpha.singer-${n}-dim`),
	...SLOTS.map((n) => `color.singer-dim.${n}`),
	...['avatar-hero', 'track', 'thumb', 'upbanner'].map((n) => `size.${n}`),
	'border.halo',
	'font.size.phone.caps',
	'font.size.phone.tab',
	'motion.push.distance',
	...['commit', 'peek', 'reveal'].map((n) => `gesture.swipe.${n}`)
];

// ENC-DS-004 (02 §3, DS-19): the two families now name the self-hosted faces and their fallback aliases.
const CHANGED_DS_19: Record<string, string[]> = {
	'font.family.sign': ['Encore Sign', 'Encore Sign Fallback', 'system-ui', 'sans-serif'],
	'font.family.body': ['Encore Body', 'Encore Body Fallback', 'system-ui', 'sans-serif']
};

// ENC-NGBE-012 (NEW-08, cheers.md §3): unlimited cheers retire the cooldown's token.
const RETIRED_NEW_08 = new Set(['motion.cheer.cooldown-taps']);

test('02 §2.5: tokens.json is the copy plus exactly the §2.5 tokens, the control edge, the sung fill, the #5851 roles and GAP-1..12', async () => {
	const { collect } = await import('../../../design/tokens/build.mjs');
	const read = (p: string) => collect(JSON.parse(readFileSync(p, 'utf8')));
	const copied = read(COPIED);
	const live = read(join(TOKENS, 'tokens.json'));
	for (const [key, tok] of copied) {
		if (RETIRED_NEW_08.has(key)) expect(live.has(key)).toBe(false);
		else expect([key, live.get(key)?.value]).toEqual([key, CHANGED_DS_19[key] ?? tok.value]);
	}
	expect([...live.keys()].filter((k) => !copied.has(k)).sort()).toEqual(
		[
			...ADDED_2_5,
			...ADDED_3596,
			...ADDED_TV77,
			...ADDED_5851,
			...ADDED_5851_PHONE,
			...ADDED_5851_TV,
			...ADDED_NGF_002
		].sort()
	);
	expect(live.get('breakpoint.admin')?.value).toBe('60em');
	expect(live.get('font.size.tv960.body')?.value).toBe('1.5rem');
	expect(live.get('color.accent.focus-tv')?.value).toBe('{color.text.primary}');
});
