import '../party/svelte-module';
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { RoomSnapshot } from '$lib/party/types';
import { at } from '$test';

// G-30 §7 (#3042): the Name and colour draft follows this phone's `me` until the guest types or picks.

const { PartyStore } = await import('$lib/party/store.svelte');
const { nameDraft } = await import('$lib/client/you/name-draft.svelte');
const { inRoot, flushSync } = await import('../party/watch.svelte');

const snap = (moment: string): RoomSnapshot =>
	JSON.parse(readFileSync(at(`tests/fixtures/party/${moment}.json`), 'utf8')).snapshot;

describe('nameDraft', () => {
	test('a later snapshot, patched into the same `me`, reaches an untouched draft', () => {
		const s = new PartyStore();
		const first = snap('theo');
		s.applySnapshot({ ...first, me: { ...first.me, slot: 1 } });
		const { value: draft, stop } = inRoot(() => nameDraft(() => s.me));
		expect([draft.name, draft.slot]).toEqual(['Sam', 1]);
		const me = s.me;
		s.applySnapshot(first);
		flushSync();
		expect(s.me).toBe(me);
		expect(draft.slot).toBe(2);
		stop();
	});

	test('a touched draft keeps what the guest typed and picked', () => {
		const s = new PartyStore();
		s.applySnapshot(snap('theo'));
		const { value: draft, stop } = inRoot(() => nameDraft(() => s.me));
		draft.touched = true;
		draft.name = 'Sammy';
		draft.slot = 7;
		s.applyDelta({ type: 'me.patch', patch: { name: 'Samuel', slot: 4 } });
		flushSync();
		expect([draft.name, draft.slot]).toEqual(['Sammy', 7]);
		stop();
	});
});
