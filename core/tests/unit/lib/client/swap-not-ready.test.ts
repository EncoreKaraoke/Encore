// #5325 (G-21, G-25 §8): in swap mode only a ready song swaps in. Any other says so and keeps swap mode, with no op.
import '../party/svelte-module';
import { afterEach, expect, mock, test } from 'bun:test';
import { historyStub } from './history-stub';

const seen: string[] = [];
const sent: unknown[] = [];
let copy: ((code: string) => string | undefined) | undefined;
void mock.module('$app/navigation', () => ({ goto: async () => {} }));
void mock.module('$app/paths', () => ({ resolve: (p: string) => p }));
void mock.module('$app/state', () => ({ page: { state: {} } }));
void mock.module('$lib/components/enc/toast/toast', () => ({ toast: { info: (s: string) => void seen.push(s) } }));
void mock.module('$lib/client/shell/session', () => ({
	ops: () => ({
		run: (op: unknown, o?: { refusalCopy?: typeof copy }) => {
			sent.push(op);
			copy = o?.refusalCopy;
		}
	})
}));
void mock.module('$lib/client/shell/history.svelte', () => historyStub());
void mock.module('$lib/client/layout.svelte', () => ({ layout: { size: 'phone' } }));
// By a name the type check doesn't follow: swap.svelte reaches the shell's history, whose PageState is the app's
// (`src/app.d.ts`), outside this tree's program.
const subject: string = '$lib/client/songs/swap.svelte';
const { startTurnSwap, swapIn, swapping, cancelSwap } = (await import(subject)) as {
	startTurnSwap: (turnId: string, title: string) => Promise<void>;
	swapIn: (song: { id: string; title: string; state: string }) => void;
	swapping: { at: { turnId: string } | null };
	cancelSwap: () => void;
};

afterEach(() => {
	seen.length = 0;
	sent.length = 0;
	cancelSwap();
});

test('a song still being made: the toast says so, no line.swap, and swap mode stays', async () => {
	await startTurnSwap('t1', 'Valerie');
	for (const state of ['prep', 'held', 'cant'] as const) swapIn({ id: 'jolene', title: 'Jolene', state });
	expect(sent).toEqual([]);
	expect(seen).toEqual(Array(3).fill("Jolene isn't ready yet. Pick a ready one; you keep your spot."));
	expect(swapping.at?.turnId).toBe('t1');
});

test('a ready song swaps in', async () => {
	await startTurnSwap('t1', 'Valerie');
	swapIn({ id: 'jolene', title: 'Jolene', state: 'ready' });
	expect(sent).toEqual([{ op: 'line.swap', turnId: 't1', songId: 'jolene' }]);
});

test("#4980 (DL-BLD-193): the server's cant_make refusal says the ready check's line; others keep the default", async () => {
	await startTurnSwap('t1', 'Valerie');
	swapIn({ id: 'jolene', title: 'Jolene', state: 'ready' });
	expect(copy?.('cant_make')).toBe("Jolene isn't ready yet. Pick a ready one; you keep your spot.");
	expect(copy?.('stale')).toBeUndefined();
});
