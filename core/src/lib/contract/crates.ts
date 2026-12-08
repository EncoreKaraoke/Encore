// 03 D-09's crate shapes on the wire. `?all=1`, `add-many`, spending an item `undo` and `cratesRev` are D-42's
// (ENC-API-142).
import type { PersonRef } from './roles';
import type { Phase, Song } from './state';

export interface CrateSummary {
	id: string;
	name: string;
	phase: Phase | null;
	hidden: boolean;
	order: number;
	/** Every item. */
	count: number;
	/** Items whose song is not `cant` (`prep` and `held` count): the guest filter and C-13's plate read it. */
	readyCount: number;
	/** Items whose song is `ready` now: a guest tile's "N ready", as the crate page's Ready now chip counts (#3926). */
	readyNow: number;
	featured: boolean;
	by?: PersonRef;
}

export interface CrateItem {
	id: string;
	songId: string;
	position: number;
}

export interface Crate extends CrateSummary {
	items: CrateItem[];
	songs: Song[];
}

/** D-42 adds `add-many` (C-14's n songs, one Undo; at most `MAX_ADD_MANY`) and `undo` (spend an item op's token). */
export type CrateItemsOp =
	| { op: 'add'; songId: string }
	| { op: 'add-many'; songIds: string[] }
	| { op: 'remove'; itemId: string }
	| { op: 'move'; itemId: string; toIndex: number }
	| { op: 'undo'; undo: string };

/** The most songs one `add-many` may name. */
export const MAX_ADD_MANY = 50;
