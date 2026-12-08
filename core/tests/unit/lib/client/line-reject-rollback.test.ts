import '../party/svelte-module';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';
import type { ServerFrame } from '$lib/contract/socket';

// G-20 (AR-22): a move in the drawer is applied at once and rolled back on its `reject`. When another phone's change
// to the line (a new turn) lands between the two, the rollback must not put back the line as it was before it.
// PartyLine.svelte's own `reorderTo` is read from the component and run against a real store and ops queue (the
// component-mount harness is gone, tests/unit/bunfig.toml).

const { PartyStore } = await import('$lib/party/store.svelte');
const { OpQueue } = await import('$lib/party/ops');
const { movedLine, everyoneIdsOf, undoneLine } = await import('$lib/client/drawer/line');

type ReorderTo = (next: string[], ids: string[]) => () => () => void;

/** The component's `reorderTo`, its TypeScript stripped, bound to `party` and line.ts's `undoneLine`. */
function reorderToOf(party: InstanceType<typeof PartyStore>): ReorderTo {
	const src = readFileSync(at('src/lib/client/drawer/PartyLine.svelte'), 'utf8');
	const m = /const reorderTo = \(next: TurnId\[\], ids: TurnId\[\]\) => \(\) => \{[\s\S]*?\n\t\};/.exec(src);
	if (!m) throw new Error('reorderTo not found in PartyLine.svelte');
	const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(`type TurnId = string;\n${m[0]}\nexport {};`);
	const body = js.replace(/export\s*\{\s*\};?/, '');
	return new Function('party', 'undoneLine', `${body}\nreturn reorderTo;`)(party, undoneLine) as ReorderTo;
}

test('a refused move rolled back after another phone added a turn keeps that turn in the line', () => {
	const party = new PartyStore();
	party.connection = 'online';
	party.room = { id: 'r1', nightId: 'n1', host: null } as never;
	for (const [id, place] of [
		['t1', 1],
		['t2', 2],
		['t3', 3]
	] as const)
		party.turns.set(id, { id, place, mine: id === 't3', singer: { singerId: `s-${id}` } } as never);
	party.lineOrder = ['t1', 't2', 't3'];
	const sent: { opId: string }[] = [];
	const fails: string[] = [];
	const q = new OpQueue({
		client: { send: (f: object) => (sent.push(f as never), true) },
		store: party,
		sink: { undo() {}, fail: (m) => void fails.push(m), saved() {} },
		newId: () => 'op-1'
	});
	const reorderTo = reorderToOf(party);

	// PartyLine's move(): t3 to the top, at once.
	const everyone = everyoneIdsOf(party.lineOrder, party.turns);
	q.run(
		{ op: 'line.move', turnId: 't3', toIndex: 0 },
		{ apply: reorderTo(movedLine(party.lineOrder, everyone, 't3', 0), ['t3']) }
	);
	expect(party.lineOrder).toEqual(['t3', 't1', 't2']);

	// Another phone adds t4; its deltas land (the coalescer's window has passed) before this phone's answer.
	party.applyDeltas([
		{ type: 'turn.upsert', turn: { id: 't4', place: 4, mine: false, singer: { singerId: 's-t4' } } as never },
		{ type: 'line.order', ids: ['t3', 't1', 't2', 't4'] }
	]);
	expect(party.lineOrder).toEqual(['t3', 't1', 't2', 't4']);

	// The move is refused: only the move comes back out.
	q.onFrame({ t: 'reject', opId: 'op-1', code: 'forbidden' } as ServerFrame);
	expect(fails.length).toBe(1);
	expect(party.turns.has('t4')).toBe(true);
	// The new turn is still waiting, and the drawer must still list it; only t3 went back.
	expect(party.lineOrder).toEqual(['t1', 't2', 't3', 't4']);
});

test('undoneLine: a refused removal comes back behind its old neighbour; one deleted meanwhile, or a moved one that left, stays gone', () => {
	const all = () => true;
	const was = ['t1', 't2', 't3'];
	// Remove t2 refused, t4 added meanwhile.
	expect(undoneLine(['t1', 't3', 't4'], was, ['t1', 't3'], ['t2'], all)).toEqual(['t1', 't2', 't3', 't4']);
	// Its neighbour ahead left too: it goes behind the next one still there, or first.
	expect(undoneLine(['t3', 't4'], was, ['t1', 't3'], ['t2'], all)).toEqual(['t2', 't3', 't4']);
	// A person's songs (t1, t3) come back in their places.
	expect(undoneLine(['t2', 't4'], was, ['t2'], ['t1', 't3'], all)).toEqual(['t1', 't2', 't3', 't4']);
	// The turn was deleted on the server meanwhile: nothing to put back.
	expect(undoneLine(['t1', 't3'], was, ['t1', 't3'], ['t2'], (id) => id !== 't2')).toEqual(['t1', 't3']);
	// A moved turn that has since left the line (it's singing now) stays out.
	expect(undoneLine(['t1', 't2'], was, ['t3', 't1', 't2'], ['t3'], all)).toEqual(['t1', 't2']);
	// Nothing landed meanwhile: exactly the line before.
	expect(undoneLine(['t3', 't1', 't2'], was, ['t3', 't1', 't2'], ['t3'], all)).toEqual(was);
});
