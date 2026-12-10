// #4855: a replayed `turn.upsert` reads `mine` as the snapshot does, so a joined duet partner's reconnect keeps it theirs.

import { expect, test } from 'bun:test';
import type { Delta, Turn } from '$lib/contract';
import { deltasFor } from '$lib/server/realtime/room-diff';

const duet = (state: 'invited' | 'open' | 'joined'): Delta =>
	({
		type: 'turn.upsert',
		turn: { id: 't1', singer: { singerId: 'ana' }, partner: { singerId: 'ben' }, duet: { state }, mine: false } as Turn
	}) as Delta;

const mine = (d: Delta, viewer: string | undefined) => {
	const [x] = deltasFor([d], viewer);
	return x.type === 'turn.upsert' ? x.turn.mine : undefined;
};

test("a joined duet's partner reads the replayed turn as theirs, like the singer", () => {
	expect(mine(duet('joined'), 'ben')).toBe(true);
	expect(mine(duet('joined'), 'ana')).toBe(true);
});

test('an invited partner, a stranger and the TV do not', () => {
	expect(mine(duet('invited'), 'ben')).toBe(false);
	expect(mine(duet('joined'), 'cal')).toBe(false);
	expect(mine(duet('joined'), undefined)).toBe(false);
});
