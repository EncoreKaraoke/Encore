// G-13 (D-08, D-11, D-12, AR-22, AR-23c): one playlist's rows and its item ops, pure so they are unit-tested apart
// from the page. The rows come from the server's items and songs; the phone keeps a copy of each list and the
// edits made offline, in order, with their `opId`.
import {
	signColourOf,
	type CrateItemsOp,
	type Playlist,
	type PlaylistItem,
	type PlaylistItemOp,
	type Song
} from '$lib/contract';
import type { ListItemView, SongView, TagView } from '$lib/party/types';
import { t } from '$lib/copy';
import { songViewOf } from '$lib/client/discover/discover';

export interface PlaylistRow {
	item: PlaylistItem;
	view: ListItemView;
	/** The song left the library (D-08 `gone`): struck through, only Remove. */
	gone: boolean;
	/** One of your picks tonight. */
	inSongs: boolean;
}

/** `view` with the song's own sign colour when the server sends one. shortcut: the wire Song has none until D-36
 *  (as the store's SongRow); until then a view's colour is its place's. */
export function lit(song: Song | undefined, view: SongView): SongView {
	const sent = (song as { signColour?: SongView['signColour'] } | undefined)?.signColour;
	return sent ? { ...view, signColour: sent } : view;
}

/** ≤ 1 tag per row: can't-make beats in-your-songs; then prep and held (C2). */
export function tagOf(state: Song['state'], inSongs: boolean): TagView | null {
	if (state === 'cant') return { label: t.song.tag.cant, variant: 'no', icon: 'alert' };
	if (inSongs) return { label: t.playlist.row.inSongs, variant: 'ok', icon: 'check' };
	if (state === 'prep') return { label: t.song.tag.prep, variant: 'warn', icon: 'cloud' };
	if (state === 'held') return { label: t.song.tag.held, variant: 'info', icon: 'pause' };
	return null;
}

export function rowsOf(pl: Playlist, mine: ReadonlySet<string>): PlaylistRow[] {
	const songs = new Map(pl.songs.map((s) => [s.id, s]));
	return pl.items.map((item, i) => {
		const song = songs.get(item.songId);
		const gone = !song;
		const inSongs = !gone && mine.has(item.songId);
		const base = song
			? songViewOf({ ...song, state: item.state }, i)
			: songViewOf(
					{
						id: item.songId,
						title: item.gone?.title ?? '',
						artist: item.gone?.artist ?? '',
						durationSec: 0,
						state: item.state,
						duet: false,
						hasGuide: false,
						signColour: signColourOf(item.songId)
					},
					i
				);
		const tag = gone ? null : tagOf(item.state, inSongs);
		return {
			item,
			gone,
			inSongs,
			view: { id: item.id, place: i + 1, song: { ...lit(song, base), tags: tag ? [tag] : [] } }
		};
	});
}

/** The list after an op, as the phone shows it before the server answers (AR-22). C-13's crate items use it too. */
export function applyOp<I extends { id: string }>(items: I[], op: PlaylistItemOp | CrateItemsOp): I[] {
	if (op.op === 'remove') return items.filter((i) => i.id !== op.itemId);
	if (op.op !== 'move') return items;
	const from = items.findIndex((i) => i.id === op.itemId);
	if (from < 0) return items;
	const out = items.slice();
	const [it] = out.splice(from, 1);
	out.splice(Math.max(0, Math.min(op.toIndex, out.length)), 0, it!);
	return out;
}

// ── On this phone: each list as last read, and the edits waiting to be sent (AR-04, AR-23c). Both name their owner
// (G-12's `ownerOf`): someone else on the phone never sees them, and finds them removed. ──

export const listKey = (id: string): string => `enc.playlist.v1.${id}`;
export const PENDING_KEY = 'enc.playlist.pending.v1';

/** An edit made offline, sent after the reconnect with its own `Idempotency-Key`. */
export interface PendingOp {
	opId: string;
	owner: string;
	playlistId: string;
	op: PlaylistItemOp;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;

function read<T>(storage: Store, key: string, ok: (v: unknown) => boolean): T | null {
	try {
		const raw = storage?.getItem(key);
		const v = raw ? (JSON.parse(raw) as unknown) : null;
		return v !== null && ok(v) ? (v as T) : null;
	} catch {
		return null;
	}
}

function write(storage: Store, key: string, v: unknown): void {
	try {
		if (v === null) storage?.removeItem(key);
		else storage?.setItem(key, JSON.stringify(v));
	} catch {
		// private mode or a full quota: the page still shows what it has
	}
}

type Kept = { owner: string; pl: Playlist };

/** `owner`'s copy of list `id`; anyone else's, or a broken one, is removed. */
export function readList(storage: Store, owner: string | null, id: string): Playlist | null {
	if (!owner) return null;
	const v = read<Kept>(storage, listKey(id), (v) => typeof v === 'object');
	if (v?.owner === owner && Array.isArray(v.pl?.items)) return v.pl;
	write(storage, listKey(id), null);
	return null;
}
export const writeList = (storage: Store, owner: string | null, id: string, pl: Playlist | null): void => {
	if (owner) write(storage, listKey(id), pl ? { owner, pl } : null);
};

/** `owner`'s waiting edits, in order; anyone else's are removed. No one known yet reads none and removes none. */
export function readPending(storage: Store, owner: string | null): PendingOp[] {
	if (!owner) return [];
	const all = read<PendingOp[]>(storage, PENDING_KEY, Array.isArray) ?? [];
	const mine = all.filter((p) => p.owner === owner);
	if (mine.length !== all.length) writePending(storage, mine);
	return mine;
}
export const writePending = (storage: Store, ops: PendingOp[]): void =>
	write(storage, PENDING_KEY, ops.length ? ops : null);
