// ENC-NGSET-003 Room settings (settings.md §1 room-settings, -first, -guest): the room group's rows and values, and
// the code row's join link, read off the party. Pure, so the rules are unit-tested; RoomSettings.svelte draws them.
import type { RoomControl, RoomView, Screen } from '$lib/contract';
import { t } from '$lib/copy';
import { nameOf } from './screens';
import { lookName } from './tv-sound';

export interface RoomRow {
	id: 'tv' | 'screens' | 'crates' | 'people' | 'who' | 'turns' | 'box';
	label: string;
	href: string;
	value?: string;
	/** AT-SET-09: the fix dot, with the value as its words ("None yet", "Pick some"). */
	fix?: boolean;
	/** The value is still being read (Crates, until its read lands): the row's end waits unseen. */
	pending?: boolean;
	/** The lock that closes its page (03 §1.5): a locked row reads Locked and still opens, as C-01's did. */
	control: RoomControl | null;
}

/** Screens' value: the one screen's name, else how many (a first night's "None yet" carries the fix dot). */
function screensValue(screens: readonly Screen[]): Pick<RoomRow, 'value' | 'fix'> {
	const live = screens.filter((s) => s.status !== 'removed');
	if (!live.length) return { value: t.confirm.inRow.noneYet, fix: true };
	if (live.length > 1) return { value: String(live.length) };
	return { value: nameOf(live[0]!, live) };
}

/** AT-SET-08 / AT-SET-11: TV and sound, Screens, Crates, Everyone, Who can do what (the host's only) and Turns.
 *  `crates` is null until the crates read lands, so the row shows no value rather than a wrong "Pick some". */
export function roomRowsOf(
	room: Pick<RoomView, 'settings' | 'screens'>,
	o: { host: boolean; here: number; away: number; crates: number | null; locks: number }
): RoomRow[] {
	const h = t.room.hub;
	const rows: RoomRow[] = [
		{
			id: 'tv',
			label: h.tvSound,
			href: '/room/tv',
			value: lookName(room.settings.tvBehind),
			control: 'settings'
		},
		{
			id: 'screens',
			label: t.host.control.screens.label,
			href: '/room/screens',
			...screensValue(room.screens),
			control: 'screens'
		},
		{
			id: 'crates',
			label: t.host.control.crates.label,
			href: '/room/crates',
			...(o.crates === null
				? { pending: true }
				: o.crates
					? { value: String(o.crates) }
					: { value: h.pickSome, fix: true }),
			control: 'crates'
		},
		{
			id: 'people',
			label: t.line.everyone,
			href: '/room/people',
			value: t.room.areas.peopleValue(o.here, o.away),
			control: 'people'
		},
		{
			id: 'who',
			label: h.who,
			href: '/room/host',
			...(o.locks ? { value: t.room.sheet.nLocked(o.locks) } : {}),
			control: null
		},
		{ id: 'turns', label: t.room.turns.title, href: '/room/turns', value: h.fairRounds, control: 'settings' }
	];
	return o.host ? rows : rows.filter((r) => r.id !== 'who');
}

/** AT-SET-25: the quiet This box row at the foot, the Server admin's only (`me.isAdmin`, from its admin session). */
export const boxRowsOf = (admin: boolean): RoomRow[] =>
	admin ? [{ id: 'box', label: t.room.box.title, href: '/room/box', control: null }] : [];

/** The link a guest's phone opens to join: this box's own address, as the TV's QR (`/join/{code}`). */
export const joinLinkOf = (origin: string, code: string): string => `${origin}/join/${encodeURIComponent(code)}`;
