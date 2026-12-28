// ENC-NGSET-014 (settings.md §1 Wide, NG-072): on the wide canvas Room settings is the list and the open page sits on
// its right. The open page's RoomShell tells the list its title and parent here, so the list can name the right side
// and give a deeper page (a crate, a person) its back row.
import { getContext, setContext } from 'svelte';

export interface SplitPage {
	title: string;
	back: string;
}

const KEY = Symbol('room-split');

/** Set by Room settings around the open page; `page` is filled by that page's shell. */
export interface RoomSplit {
	page: SplitPage | null;
}

export const setRoomSplit = (split: RoomSplit): void => void setContext(KEY, split);
export const roomSplit = (): RoomSplit | undefined => getContext<RoomSplit | undefined>(KEY);

/** The room group's row whose page `path` is, or under: `/room/crates/abc` is Crates'. */
export function rowOf<T extends { href: string }>(rows: readonly T[], path: string): T | null {
	return rows.find((r) => path === r.href || path.startsWith(`${r.href}/`)) ?? null;
}
