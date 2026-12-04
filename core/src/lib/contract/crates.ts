// 03 D-09's crate shapes on the wire. `?all=1`, `add-many`, spending an item `undo` and `cratesRev` are D-42's
// (ENC-API-142); featuring is ENC-API-046's.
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

export type CrateItemsOp =
	{ op: 'add'; songId: string } | { op: 'remove'; itemId: string } | { op: 'move'; itemId: string; toIndex: number };
