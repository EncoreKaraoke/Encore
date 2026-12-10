import { test, expect } from 'bun:test';
import { notYetTarget, minutesLeft } from '$lib/on-deck';
import { deckBumpNotice } from '$lib/phrasing/turn-phrasing';
import { applyAndReseq, type QueueEntry } from '$lib/contract';

const e = (id: string, singerId: string, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: `m-${id}`,
	singerId,
	status: 'queued',
	rotationSeq: 0,
	addedAt: 0,
	...over
});
const all = () => true;

test('Not yet steps behind the next singer, landing right after them', () => {
	const q = [e('a', 'maya'), e('b', 'theo'), e('c', 'ana')];
	expect(notYetTarget(q, 'a', all)).toEqual({ toIdx: 1, singerId: 'theo' });
});

/** Press Not yet on `id`, and return the queue the server commits. */
function pressNotYet(q: QueueEntry[], id: string, playable: (x: QueueEntry) => boolean = all) {
	const queue = q.map((x, i) => ({ ...x, rotationSeq: i }));
	const t = notYetTarget(queue, id, playable);
	if (!t) return null;
	const after = applyAndReseq(queue, { op: 'line.let-others-first', id, toIdx: t.toIdx });
	return { named: t.singerId, order: after.map((x) => x.id), next: after.find(playable)?.singerId };
}

test('Not yet lets the NEXT OTHER singer go first, even with my own next pick in between', () => {
	// The bug: [maya1, maya2, theo1] became [maya2, theo1, maya1] — Maya still next, Theo never let through.
	expect(pressNotYet([e('maya1', 'maya'), e('maya2', 'maya'), e('theo1', 'theo')], 'maya1')).toEqual({
		named: 'theo',
		order: ['theo1', 'maya1', 'maya2'],
		next: 'theo'
	});
});

test('Not yet skips a song still cooking, and the singer it names is the one who sings next', () => {
	const r = pressNotYet([e('a', 'maya'), e('b', 'theo'), e('c', 'maya'), e('d', 'ana')], 'a', (x) => x.id !== 'b');
	// Theo's cooking song keeps its place; both of Maya's picks step behind Ana.
	expect(r).toEqual({ named: 'ana', order: ['b', 'd', 'a', 'c'], next: 'ana' });
});

test('Not yet hides when nobody is behind; one already used is offered again (#5331)', () => {
	expect(notYetTarget([e('a', 'maya')], 'a', all)).toBeNull();
	expect(notYetTarget([e('a', 'maya', { deferred: true }), e('b', 'theo')], 'a', all)).toEqual({
		toIdx: 1,
		singerId: 'theo'
	});
});

test('minutesLeft', () => {
	expect(minutesLeft(null)).toBeNull();
	expect(minutesLeft(40)).toBe('under a minute');
	expect(minutesLeft(130)).toBe('~2 min');
});

test('the bumped notice names who goes first, never who moved it', () => {
	expect(deckBumpNotice('Ana', true)).toBe('Ana goes first, then you');
	expect(deckBumpNotice('Ana', false)).toBe('Ana goes first');
});

test('a cross-singer move-to-index keeps the moved entry`s key and guide (what the repro saw survive)', () => {
	const q = [e('theo1', 'theo', { keyShift: -1, guideLevel: 0.3 }), e('ana1', 'ana'), e('ana2', 'ana')].map((x, i) => ({
		...x,
		rotationSeq: i
	}));
	const after = applyAndReseq(q, { op: 'line.move', id: 'ana2', toIdx: 0 });
	expect(after.find((x) => x.id === 'theo1')).toMatchObject({ keyShift: -1, guideLevel: 0.3 });
});
