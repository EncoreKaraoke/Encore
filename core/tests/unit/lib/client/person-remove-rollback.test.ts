import '../party/svelte-module';
import { expect, test } from 'bun:test';

// #5457: C-11's Remove takes the person's turns out at once; a refused removal puts back only those turns, so a change
// to the line that landed while the request was out (another phone's add, a move) stays.

const { PartyStore } = await import('$lib/party/store.svelte');
const { takeOutTurnsOf } = await import('$lib/client/room/people');

const turn = (id: string, singerId: string) => ({ id, singer: { singerId } }) as never;

test('a refused removal puts back only their turns: a turn added meanwhile stays', () => {
	const party = new PartyStore();
	party.turns.set('t1', turn('t1', 'sam'));
	party.turns.set('t2', turn('t2', 'jo'));
	party.turns.set('t3', turn('t3', 'alex'));
	party.turns.set('t4', turn('t4', 'jo'));
	party.lineOrder = ['t1', 't2', 't3', 't4'];

	const putBack = takeOutTurnsOf(party, 'jo');
	expect(party.lineOrder).toEqual(['t1', 't3']);

	// While the removal is out, another phone adds t5. The old rollback wrote back the captured line and lost it.
	party.turns.set('t5', turn('t5', 'kim'));
	party.lineOrder = ['t1', 't3', 't5'];

	putBack();
	// Jo's turns are back behind the turn each followed, and t5 is kept.
	expect(party.lineOrder).toEqual(['t1', 't2', 't3', 't4', 't5']);
});

test('a refused removal does not bring back a turn of theirs that left the line meanwhile', () => {
	const party = new PartyStore();
	party.turns.set('t1', turn('t1', 'jo'));
	party.turns.set('t2', turn('t2', 'sam'));
	party.lineOrder = ['t1', 't2'];

	const putBack = takeOutTurnsOf(party, 'jo');
	// Jo's turn started (or was taken out) elsewhere: the store no longer has it.
	party.turns.delete('t1');
	putBack();
	expect(party.lineOrder).toEqual(['t2']);
});

test('a refused removal leaves a turn of theirs that stepped out meanwhile out of the line (#5600)', () => {
	const party = new PartyStore();
	party.turns.set('t1', turn('t1', 'jo'));
	party.turns.set('t2', turn('t2', 'sam'));
	party.lineOrder = ['t1', 't2'];

	const putBack = takeOutTurnsOf(party, 'jo');
	// Jo stepped t1 out (D-37) while the removal was out: still in the store, not in the line.
	party.turns.set('t1', { id: 't1', singer: { singerId: 'jo' }, out: true } as never);
	putBack();
	expect(party.lineOrder).toEqual(['t2']);
});
