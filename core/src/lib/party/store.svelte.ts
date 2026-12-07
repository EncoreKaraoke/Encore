// The one party store every surface reads (01 §4.1, AR-10, AR-11, AR-14). Only applySnapshot and applyDeltas
// write it, and patchTurn for an op's optimistic change. Rows keep the wire shape, so derive.ts takes them as they are on both server and client (DL-BLD-26).
import { SvelteMap } from 'svelte/reactivity';
import { nextUpOf } from './derive';
import type {
	Delta,
	MeView,
	Now,
	Person,
	PersonId,
	PersonView,
	RecapTotals,
	RoomNotice,
	RoomSnapshot,
	RoomView,
	Song,
	SongId,
	SongView,
	Turn,
	TurnId,
	TurnView
} from './types';
import type { TvExtraKey } from '$lib/contract';

type Cheers = RoomSnapshot['cheers'];
type TvStatus = RoomSnapshot['tv']['status'];
// shortcut: the wire Song has no signColour or tags until D-36; they are read off the row when the server sends them.
type SongRow = Song & Partial<Pick<SongView, 'signColour' | 'tags'>>;

export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Writes only the fields that changed, so a row's other readers don't rerun. True when anything changed. */
export function patch<T extends object>(row: T, next: Partial<T>, drop = false): boolean {
	const r = row as Record<string, unknown>;
	let changed = false;
	for (const [k, v] of Object.entries(next))
		if (!same(r[k], v)) {
			r[k] = v;
			changed = true;
		}
	if (drop)
		for (const k of Object.keys(r))
			if (!(k in next)) {
				delete r[k];
				changed = true;
			}
	return changed;
}

/** `left`, `removed`, `full` and `expired` are terminal: the server closed the socket on purpose and nothing redials
 *  (#2265). `expired` is the admin channel's 4401 (D-45). */
export type Connection = 'connecting' | 'online' | 'reconnecting' | 'offline' | 'left' | 'removed' | 'full' | 'expired';

export class PartyStore {
	// Written by PartyClient (ST-004), not by snapshots or deltas.
	connection = $state<Connection>('connecting');
	/** When the next reconnect attempt is due (epoch ms, AR-25), or null while one is in flight or none is waiting.
	 *  T-16's "Trying again in {n} s". */
	retryAt = $state<number | null>(null);
	/** S-09-AT-11: the socket answered `hello` with `starting`, so the box is still starting, until a snapshot comes.
	 *  The layouts show S-09 meanwhile, and the redials it takes are no dropped connection (no S-01 banner). */
	starting = $state(false);
	/** Core's clock minus this page's, ms, from the socket's `hb` answers (#3586); 0 until the first. */
	clockOffsetMs = $state(0);
	/** Core's time now, ms: the clock `Now.positionAt` is stamped on, so the playhead is read on it, not on this
	 *  device's own clock, which can be seconds out. */
	serverNow(): number {
		return Date.now() + this.clockOffsetMs;
	}
	/** The last server revision applied (01 §5.2). */
	rev = $state(0);
	/** How many whole snapshots this store has taken: one replaces the room, where a delta changes it (C-09, #3031). */
	snapshots = $state(0);
	/** Room-action notices on screen, each for 5 s (R23). */
	notices = $state<RoomNotice[]>([]);
	/** `/tv` only: the TV extras on for this screen (03 D-48); `{}` = all off. */
	tvExtras = $state<Partial<Record<TvExtraKey, boolean>>>({});

	room = $state<RoomView | null>(null);
	me = $state<MeView | null>(null);
	people = new SvelteMap<PersonId, Person>();
	songs = new SvelteMap<SongId, SongRow>();
	turns = new SvelteMap<TurnId, Turn>();
	lineOrder = $state<TurnId[]>([]);
	now = $state<Now | null>(null);
	cheers = $state<Cheers>({ people: 0, cheering: [], recent: [] });
	tv = $state<TvStatus>('ok');
	recap = $state<RecapTotals | null>(null);

	here = $derived([...this.people.values()].filter((p) => p.here));
	myTurns = $derived(this.lineOrder.filter((id) => this.turns.get(id)?.mine));
	nextUp = $derived(nextUpOf(this.lineOrder, this.turns, this.now));

	/** One counter per row (`turn:id`, `person:id`, `song:id`), bumped when the row changes: what a view caches on. */
	#rev = new SvelteMap<string, number>();
	/* eslint-disable svelte/prefer-svelte-reactivity -- plain bookkeeping, never rendered; #rev is what readers track */
	#views = new Map<string, { version: number; a: unknown; b: unknown; c: unknown; view: unknown }>();
	/** How many turns, `now` and mounted shelves use each song; a song at 0 goes after the batch (DL-BLD-27). */
	#songRefs = new Map<SongId, number>();
	#held = new Map<SongId, number>();
	#unused = new Set<SongId>();
	/* eslint-enable svelte/prefer-svelte-reactivity */

	applySnapshot(s: RoomSnapshot) {
		this.snapshots++;
		if (this.room) patch(this.room, s.room, true);
		else this.room = s.room;
		if (this.me && s.me) patch(this.me, s.me, true);
		else this.me = s.me;
		this.#sync('person', this.people, s.people, (p) => p.singerId);
		this.#sync('song', this.songs, s.songs, (x) => x.id);
		this.#sync('turn', this.turns, s.turns, (t) => t.id);
		// A stepped-out turn (D-37) is in `turns` but not in the line.
		this.#setOrder(s.turns.filter((t) => !t.out).map((t) => t.id));
		this.#setNow(s.now);
		this.cheers = s.cheers;
		this.tv = s.tv.status;
		this.recap = s.recap;
		this.#recount();
	}

	/** Applies one coalesced batch, then drops the songs nothing uses any more. */
	applyDeltas(batch: readonly Delta[]) {
		for (const d of batch) this.#apply(d);
		this.#prune();
	}

	applyDelta(d: Delta) {
		this.applyDeltas([d]);
	}

	/** An op's optimistic change to one turn (AR-22), shown at once; the returned rollback puts those fields back.
	 *  Written into the row in place: a copy in its slot is not reactive, so later snapshots would patch it unseen. */
	patchTurn(id: TurnId, fields: Partial<Turn>): () => void {
		const row = this.turns.get(id);
		if (!row) return () => {};
		const back = Object.fromEntries(Object.keys(fields).map((k) => [k, row[k as keyof Turn]])) as Partial<Turn>;
		if (patch(row, fields)) this.#bump(`turn:${id}`);
		return () => {
			const cur = this.turns.get(id);
			if (cur && patch(cur, back)) this.#bump(`turn:${id}`);
		};
	}

	/** A mounted shelf keeps its songs in the store until it calls the returned release. */
	hold(songIds: readonly SongId[]): () => void {
		for (const id of songIds) {
			this.#held.set(id, (this.#held.get(id) ?? 0) + 1);
			this.#ref(id, 1);
		}
		return () => {
			for (const id of songIds) {
				const n = (this.#held.get(id) ?? 0) - 1;
				if (n > 0) this.#held.set(id, n);
				else this.#held.delete(id);
				this.#ref(id, -1);
			}
			this.#prune();
		};
	}

	/** The same object until the person's row changes, so a re-render allocates nothing. */
	personView(id: PersonId): PersonView | null {
		const p = this.people.get(id);
		if (!p) return null;
		return this.#cached(`person:${id}`, this.#version(`person:${id}`), null, null, null, () => ({
			id: p.singerId,
			name: p.name,
			firstName: p.firstName,
			slot: p.slot,
			here: p.here,
			away: p.away,
			isHost: p.isHost,
			joinedAt: p.joinedAt,
			...(p.awaySince !== undefined ? { awaySince: p.awaySince } : {}),
			sungTonight: p.sungTonight
		}));
	}

	songView(id: SongId): SongView | null {
		const s = this.songs.get(id);
		if (!s) return null;
		return this.#cached(`song:${id}`, this.#version(`song:${id}`), null, null, null, () => ({
			id: s.id,
			title: s.title,
			artist: s.artist,
			...(s.year !== undefined ? { year: s.year } : {}),
			durationSec: s.durationSec,
			state: s.state,
			duet: s.duet,
			signColour: s.signColour ?? 'pink',
			tags: s.tags ?? []
		}));
	}

	/** The turn with its people and song resolved; new only when the turn, its people or its song change. */
	turnView(id: TurnId): TurnView | null {
		const t = this.turns.get(id);
		if (!t) return null;
		const singer = this.personView(t.singer.singerId);
		const partner = t.partner ? this.personView(t.partner.singerId) : null;
		const song = this.songView(t.songId);
		if (!singer || !song || (t.partner && !partner)) return null;
		// The person and song views are themselves cached, so their identity stands in for their versions.
		return this.#cached(`turn:${id}`, this.#version(`turn:${id}`), singer, partner, song, () => ({
			id: t.id,
			place: t.place,
			singer,
			partner,
			song,
			status: t.status,
			mine: t.mine,
			etaMin: t.etaMin,
			...(t.forRoom && { forRoom: true as const })
		}));
	}

	#version(key: string) {
		return this.#rev.get(key) ?? 0;
	}

	#bump(key: string) {
		this.#rev.set(key, this.#version(key) + 1);
	}

	/** A hit compares a number and up to three references, so it allocates nothing. */
	#cached<V>(id: string, version: number, a: unknown, b: unknown, c: unknown, build: () => V): V {
		const hit = this.#views.get(id);
		if (hit && hit.version === version && hit.a === a && hit.b === b && hit.c === c) return hit.view as V;
		const view = build();
		this.#views.set(id, { version, a, b, c, view });
		return view;
	}

	#apply(d: Delta) {
		switch (d.type) {
			case 'turn.upsert': {
				const was = this.turns.get(d.turn.id)?.songId;
				this.#upsert('turn', this.turns, d.turn.id, d.turn);
				if (was !== d.turn.songId) {
					if (was) this.#ref(was, -1);
					this.#ref(d.turn.songId, 1);
				}
				return;
			}
			case 'turn.remove':
				this.#remove('turn', this.turns, d.id);
				if (this.lineOrder.includes(d.id)) this.lineOrder = this.lineOrder.filter((id) => id !== d.id);
				return;
			case 'line.order':
				return this.#setOrder(d.ids);
			case 'person.upsert':
				return this.#upsert('person', this.people, d.person.singerId, d.person);
			case 'person.remove':
				return this.#remove('person', this.people, d.id);
			case 'song.upsert':
				this.#upsert('song', this.songs, d.song.id, d.song);
				if (!this.#songRefs.has(d.song.id)) this.#unused.add(d.song.id);
				return;
			case 'playback': {
				const was = this.now?.songId;
				this.#setNow(d.now);
				if (was !== d.now?.songId) {
					if (was) this.#ref(was, -1);
					if (d.now) this.#ref(d.now.songId, 1);
				}
				return;
			}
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
				// A phone's `tv.status` is the room's TV seat; a screen's own state (`screen`) is the TV channel's.
				if ('status' in d) this.tv = d.status;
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

	#upsert<T extends object>(kind: string, rows: SvelteMap<string, T>, id: string, next: T) {
		const row = rows.get(id);
		if (row) {
			if (patch(row, next, true)) this.#bump(`${kind}:${id}`);
			return;
		}
		const fresh = $state({ ...next });
		rows.set(id, fresh);
		this.#bump(`${kind}:${id}`);
	}

	#remove<T extends object>(kind: string, rows: SvelteMap<string, T>, id: string) {
		const row = rows.get(id);
		if (!row) return;
		if (kind === 'turn') this.#ref((row as Turn).songId, -1);
		rows.delete(id);
		this.#views.delete(`${kind}:${id}`);
		this.#bump(`${kind}:${id}`);
	}

	#sync<T extends object>(kind: string, rows: SvelteMap<string, T>, list: readonly T[], idOf: (row: T) => string) {
		const ids = new Set(list.map(idOf)); // eslint-disable-line svelte/prefer-svelte-reactivity -- local lookup
		for (const id of rows.keys()) if (!ids.has(id)) this.#remove(kind, rows, id);
		for (const row of list) this.#upsert(kind, rows, idOf(row), row);
	}

	#ref(id: SongId, by: number) {
		const n = (this.#songRefs.get(id) ?? 0) + by;
		if (n > 0) this.#songRefs.set(id, n);
		else {
			this.#songRefs.delete(id);
			this.#unused.add(id);
		}
	}

	/** A snapshot is whole, so its counts are rebuilt rather than patched; its songs all stay until a delta. */
	#recount() {
		this.#songRefs.clear();
		this.#unused.clear();
		for (const [id, n] of this.#held) this.#songRefs.set(id, n);
		const use = (id: SongId) => this.#songRefs.set(id, (this.#songRefs.get(id) ?? 0) + 1);
		for (const t of this.turns.values()) use(t.songId);
		if (this.now) use(this.now.songId);
		for (const id of this.songs.keys()) if (!this.#songRefs.has(id)) this.#unused.add(id);
	}

	#prune() {
		for (const id of this.#unused) if (!this.#songRefs.has(id)) this.#remove('song', this.songs, id);
		this.#unused.clear();
	}

	#setOrder(ids: TurnId[]) {
		if (!same(this.lineOrder, ids)) this.lineOrder = ids;
	}

	#setNow(now: Now | null) {
		if (this.now && now && this.now.turnId === now.turnId) patch(this.now, now, true);
		else this.now = now;
	}
}

/** The page's one store (01 §4.1), shared by (client), (moment) and /tv. Only the browser's PartyClient writes it,
 *  so the server's copy stays empty. */
export const party = new PartyStore();
