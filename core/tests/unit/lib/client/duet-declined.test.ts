// G-28 §6 (#5330): "{name} said not this time." offers Ask someone else only while the pick still waits; the turn on
// stage is the song being sung, so its toast is a plain line and nothing is removed.
import '../party/svelte-module';
import { afterEach, expect, mock, test } from 'bun:test';
import { historyStub } from './history-stub';

const seen: { kind: string; action?: () => void }[] = [];
const sent: unknown[] = [];
void mock.module('$lib/components/enc/toast/toast', () => ({
	toast: {
		info: () => void seen.push({ kind: 'info' }),
		action: (_: string, o: { onaction: () => void }) => void seen.push({ kind: 'action', action: o.onaction })
	}
}));
const applied: (() => () => void)[] = [];
void mock.module('$lib/client/shell/ops-queue', () => ({
	ops: () => ({
		run: (op: unknown, o?: { apply?: () => () => void }) => {
			sent.push(op);
			if (o?.apply) applied.push(o.apply);
		}
	})
}));
void mock.module('$lib/client/shell/history.svelte', () => historyStub());
// By a name the type check doesn't follow: duet-toasts reaches the shell's history, whose PageState is the app's.
const subject: string = '$lib/client/duet/duet-toasts.svelte';
const { declinedToast } = (await import(subject)) as {
	declinedToast: (n: unknown, mine: ReadonlyMap<string, string>) => boolean;
};
const { party } = await import('$lib/party/store.svelte');

const notice = { key: 'notice.duetDeclined', by: { singerId: 'priya' }, turnId: 't1', at: '' } as never;
const mine = new Map([['t1', 'islands']]);
afterEach(() => {
	seen.length = 0;
	sent.length = 0;
	applied.length = 0;
	party.lineOrder = [];
	party.turns.clear();
	party.now = null;
});

test('a waiting pick: Ask someone else takes it out', () => {
	party.turns.set('t1', { id: 't1', songId: 'islands', status: 'queued' } as never);
	expect(declinedToast(notice, mine)).toBe(true);
	expect(seen.map((s) => s.kind)).toEqual(['action']);
	seen[0]!.action!();
	expect(sent).toEqual([{ op: 'line.remove', turnId: 't1' }]);
});

test('#4980 (DL-BLD-193): Ask someone else takes the pick out of your songs at once, before the answer', () => {
	party.turns.set('t1', { id: 't1', songId: 'islands', status: 'queued', mine: true } as never);
	party.turns.set('t2', { id: 't2', songId: 'valerie', status: 'queued', mine: true } as never);
	party.lineOrder = ['t1', 't2'];
	declinedToast(notice, mine);
	seen[0]!.action!();
	applied[0]!();
	// A new pick of the song now reads no turn of it, so it is a new one, not "Already in your songs".
	expect(party.myTurns).toEqual(['t2']);
});

test('the turn on stage: a plain line, and nothing is removed', () => {
	party.now = { turnId: 't1', songId: 'islands' } as never;
	expect(declinedToast(notice, mine)).toBe(true);
	expect(seen.map((s) => s.kind)).toEqual(['info']);
	expect(sent).toEqual([]);
});

test('#4515: a no to your ask on their turn: a plain line, and their turn is left alone', () => {
	party.turns.set('t1', { id: 't1', songId: 'islands', status: 'queued' } as never);
	expect(declinedToast(notice, new Map())).toBe(true);
	expect(seen.map((s) => s.kind)).toEqual(['info']);
	expect(sent).toEqual([]);
});

test('a pick that reached the stage after the toast: the action removes nothing', () => {
	party.turns.set('t1', { id: 't1', songId: 'islands', status: 'queued' } as never);
	declinedToast(notice, mine);
	party.turns.delete('t1');
	party.now = { turnId: 't1', songId: 'islands' } as never;
	seen[0]!.action!();
	expect(sent).toEqual([]);
});
