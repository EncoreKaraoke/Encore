import '../party/svelte-module';
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// ENC-NGBE-012 (NEW-08, cheers.md §4): a tap is one cheer, a press held streams 8 a second batched into a few ops,
// the combo counts until 1.5 s pass with none, and the cooldown is gone.

const { CheerStream, COMBO_END_MS, MAX_N, comboOn } = await import('$lib/client/cheer/cheer-stream.svelte');

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function rig() {
	const ticks: number[] = [];
	const ops: number[] = [];
	const s = new CheerStream((n) => ticks.push(n));
	return { s, ticks, ops, send: (n: number) => void ops.push(n) };
}
const total = (ops: number[]) => ops.reduce((a, b) => a + b, 0);

test('AT-CH-04: Clap held 3 s sends about 24 cheers in at most 12 ops, and the combo reads 24', () => {
	const { s, ops, send } = rig();
	s.press('clap', send);
	jest.advanceTimersByTime(2_999);
	s.release();
	jest.advanceTimersByTime(1_000); // the last batch goes out
	expect(total(ops)).toBe(24);
	expect(ops.length).toBeLessThanOrEqual(12);
	expect(Math.max(...ops)).toBeLessThanOrEqual(MAX_N);
	expect(ops[0]).toBe(1); // the first cheer leaves on the press, not a batch later
	expect(s.combo).toEqual({ key: 'clap', n: 24 });
	expect(comboOn(s, 'clap')).toBe(24);
	expect(comboOn(s, 'love')).toBe(0);
});

test('AT-CH-05: 6 quick taps send all 6, with no rest; nothing is refused for volume', () => {
	const { s, ops, ticks, send } = rig();
	for (let i = 0; i < 6; i++) {
		s.cheer('love', send);
		jest.advanceTimersByTime(80);
	}
	jest.advanceTimersByTime(1_000);
	expect(total(ops)).toBe(6);
	expect(ticks).toEqual([1, 2, 3, 4, 5, 6]);
	// A seventh, eighth... still send: there is no cooldown.
	for (let i = 0; i < 20; i++) s.cheer('love', send);
	jest.advanceTimersByTime(2_000);
	expect(total(ops)).toBe(26);
});

test('AT-CH-06: the combo clears 1.5 s after its last cheer; a cheer before then keeps it going', () => {
	const { s, send } = rig();
	s.cheer('clap', send);
	s.cheer('clap', send);
	jest.advanceTimersByTime(COMBO_END_MS - 1);
	s.cheer('clap', send);
	expect(s.combo?.n).toBe(3);
	jest.advanceTimersByTime(COMBO_END_MS - 1);
	expect(s.combo?.n).toBe(3);
	jest.advanceTimersByTime(1);
	expect(s.combo).toBeNull();
	// One tap is a cheer with no badge.
	s.cheer('clap', send);
	expect(comboOn(s, 'clap')).toBe(0);
});

test('another kind sends what is left of the one before at once, and starts its own combo', () => {
	const { s, send } = rig();
	const sent: string[] = [];
	const as = (k: string) => (n: number) => {
		send(n);
		sent.push(`${k}×${n}`);
	};
	s.cheer('clap', as('clap'));
	s.cheer('clap', as('clap')); // held back by the batch window
	s.cheer('love', as('love'));
	expect(sent).toEqual(['clap×1', 'clap×1']); // the held-back Clap goes at once, under its own kind
	expect(s.combo).toEqual({ key: 'love', n: 1 });
	jest.advanceTimersByTime(300);
	expect(sent).toEqual(['clap×1', 'clap×1', 'love×1']);
});

test('#6285: a held batch goes to the song it was pressed for when the next song comes on, and none is lost', () => {
	let onStage = 'a';
	const s = new CheerStream(
		() => {},
		() => onStage
	);
	const sent: string[] = [];
	const send = (n: number) => void sent.push(`${s.sendingFor}×${n}`);
	s.press('clap', send); // a cheer every 125 ms: at 0, 125, 250, 375, 500
	jest.advanceTimersByTime(250); // the first went at once; two wait in the batch window
	expect(sent).toEqual(['a×1']);
	// The song changes with those two waiting: the window's end still sends them to song a.
	onStage = 'b';
	jest.advanceTimersByTime(125);
	expect(sent).toEqual(['a×1', 'a×2']);
	expect(s.combo).toEqual({ key: 'clap', n: 1 }); // 375's cheer is song b's, a combo of its own
	// Another change with b's cheer waiting: the next cheer sends it to b at once, ahead of c's.
	onStage = 'c';
	jest.advanceTimersByTime(125);
	expect(sent).toEqual(['a×1', 'a×2', 'b×1']);
	s.release();
	jest.advanceTimersByTime(1_000);
	expect(sent).toEqual(['a×1', 'a×2', 'b×1', 'c×1']); // all 5 sent, each to its own song
	expect(s.sendingFor).toBeNull();
});

test('every 10th cheer of a combo is a medium tick', () => {
	const { s, ticks, send } = rig();
	for (let i = 0; i < 10; i++) s.cheer('star', send);
	expect(ticks.at(-1)).toBe(10);
});

test('AT-CH-07: useCheerCooldown is gone from the code and motion.cheer.cooldown-taps from the tokens', () => {
	const root = join(import.meta.dir, '../../../../src');
	const files: string[] = [];
	const walk = (dir: string) => {
		for (const f of readdirSync(dir)) {
			const p = join(dir, f);
			if (statSync(p).isDirectory()) walk(p);
			else if (/\.(ts|svelte|css)$/.test(f)) files.push(p);
		}
	};
	walk(root);
	const hits = files.filter((f) => /useCheerCooldown|cooldown-taps/.test(readFileSync(f, 'utf8')));
	expect(hits).toEqual([]);
	expect(readFileSync(join(root, '../design/tokens/tokens.json'), 'utf8')).not.toContain('cooldown-taps');
});
