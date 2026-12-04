// The one party store every surface reads (01 §4.1, AR-10, AR-11, AR-14). Only applySnapshot and applyDelta
// write it. Rows keep the wire shape, so derive.ts takes them as they are on both server and client.
import { SvelteMap } from 'svelte/reactivity';
import { nextUpOf } from './derive';
import type {
	Delta,
	MeView,
	Now,
	Person,
	PersonId,
	RecapTotals,
	RoomNotice,
	RoomSnapshot,
	RoomView,
	Song,
	SongId,
	Turn,
	TurnId
} from './types';
import type { TvExtraKey } from '$lib/contract';

type Cheers = RoomSnapshot['cheers'];
type TvStatus = RoomSnapshot['tv']['status'];

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Writes only the fields that changed, so a row's other readers don't rerun. */
function patch<T extends object>(row: T, next: Partial<T>, drop = false) {
	const r = row as Record<string, unknown>;
	for (const [k, v] of Object.entries(next)) if (!same(r[k], v)) r[k] = v;
	if (drop) for (const k of Object.keys(r)) if (!(k in next)) delete r[k];
}

function upsert<T extends object>(rows: SvelteMap<string, T>, id: string, next: T) {
	const row = rows.get(id);
	if (row) patch(row, next, true);
	else {
		const fresh = $state({ ...next });
		rows.set(id, fresh);
	}
}

function sync<T extends object>(rows: SvelteMap<string, T>, list: readonly T[], idOf: (row: T) => string) {
	const ids = new Set(list.map(idOf));
	for (const id of rows.keys()) if (!ids.has(id)) rows.delete(id);
	for (const row of list) upsert(rows, idOf(row), row);
}

export type Connection = 'connecting' | 'online' | 'reconnecting' | 'offline';

export class PartyStore {
	// Written by PartyClient (ST-004), not by snapshots or deltas.
	connection = $state<Connection>('connecting');
	/** The last server revision applied (01 §5.2). */
	rev = $state(0);
	/** Room-action notices on screen, each for 5 s (R23). */
	notices = $state<RoomNotice[]>([]);
	/** `/tv` only: the TV extras on for this screen (03 D-48); `{}` = all off. */
	tvExtras = $state<Partial<Record<TvExtraKey, boolean>>>({});

	room = $state<RoomView | null>(null);
	me = $state<MeView | null>(null);
	people = new SvelteMap<PersonId, Person>();
	/** Songs only accumulate: no delta removes one. */
	songs = new SvelteMap<SongId, Song>();
	turns = new SvelteMap<TurnId, Turn>();
	lineOrder = $state<TurnId[]>([]);
	now = $state<Now | null>(null);
	cheers = $state<Cheers>({ people: 0, cheering: [], recent: [] });
	tv = $state<TvStatus>('ok');
	recap = $state<RecapTotals | null>(null);

	here = $derived([...this.people.values()].filter((p) => p.here));
	myTurns = $derived(this.lineOrder.filter((id) => this.turns.get(id)?.mine));
	nextUp = $derived(nextUpOf(this.lineOrder, this.turns, this.now));

	applySnapshot(s: RoomSnapshot) {
		if (this.room) patch(this.room, s.room, true);
		else this.room = s.room;
		if (this.me && s.me) patch(this.me, s.me, true);
		else this.me = s.me;
		sync(this.people, s.people, (p) => p.singerId);
		sync(this.songs, s.songs, (x) => x.id);
		sync(this.turns, s.turns, (t) => t.id);
		this.setOrder(s.turns.map((t) => t.id));
		this.setNow(s.now);
		this.cheers = s.cheers;
		this.tv = s.tv.status;
		this.recap = s.recap;
	}

	applyDelta(d: Delta) {
		switch (d.type) {
			case 'turn.upsert':
				return upsert(this.turns, d.turn.id, d.turn);
			case 'turn.remove':
				this.turns.delete(d.id);
				if (this.lineOrder.includes(d.id)) this.lineOrder = this.lineOrder.filter((id) => id !== d.id);
				return;
			case 'line.order':
				return this.setOrder(d.ids);
			case 'person.upsert':
				return upsert(this.people, d.person.singerId, d.person);
			case 'person.remove':
				return void this.people.delete(d.id);
			case 'song.upsert':
				return upsert(this.songs, d.song.id, d.song);
			case 'playback':
				return this.setNow(d.now);
			case 'cheers':
				this.cheers = { people: d.people, cheering: d.cheering, recent: d.recent };
				return;
			case 'room.patch':
				if (this.room) patch(this.room, d.patch);
				return;
			case 'me.patch':
				if (this.me) patch(this.me, d.patch);
				return;
			case 'tv.status':
				this.tv = d.status;
				return;
			case 'recap':
				this.recap = d.recap;
				return;
			case 'room.ended':
				if (this.room) this.room.ended = { at: d.at, undoUntil: d.undoUntil, by: d.by };
				return;
			// Moments for the screens, not state: PartyClient routes them.
			case 'turn.you-up':
			case 'room.removed-you':
				return;
		}
	}

	private setOrder(ids: TurnId[]) {
		if (!same(this.lineOrder, ids)) this.lineOrder = ids;
	}

	private setNow(now: Now | null) {
		if (this.now && now && this.now.turnId === now.turnId) patch(this.now, now, true);
		else this.now = now;
	}
}
