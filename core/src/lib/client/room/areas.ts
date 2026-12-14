// The Room settings areas (C-01 §4) as the shell's split view lists them (C-04 §3.1, ENC-WIDE-005), and the two rules
// every Room settings page shares: which area a path belongs to, and where its Back goes. Pure, so unit-tested.
// Only the rows that open a page are here, label and icon. The Host row says who the host is, so RoomAreas and
// HubAreas draw it from `hostRowOf` (hub.ts); the hub adds Tonight's moments, The box, the helpers and the values.
import type { RoomControl } from '$lib/contract';
import { t } from '$lib/copy';

export type AreaIcon = 'check' | 'queue' | 'moon' | 'people' | 'host' | 'mic' | 'bolt' | 'qr' | 'guide' | 'browse';

export interface Area {
	href: string;
	label: string;
	icon: AreaIcon;
	/** The lock that gates its page (03 §1.5); its row reads "Locked" while that is locked. */
	control: RoomControl | null;
}

export interface AreaGroup {
	id: 'tonight' | 'party' | 'tv';
	title: string;
	areas: Area[];
}

const a = t.room.areas;

/** `nav`: the split view's own list, which starts with Tonight's "Ready for tonight" row (C-01 §4). */
export function areaGroups(nav: boolean): AreaGroup[] {
	const groups: AreaGroup[] = [
		{
			id: 'party',
			title: a.group.party,
			areas: [
				{ href: '/room/turns', label: t.room.turns.title, icon: 'queue', control: 'settings' },
				{ href: '/room/phases', label: t.host.control.phases.label, icon: 'moon', control: 'phases' },
				{ href: '/room/people', label: t.host.control.people.label, icon: 'people', control: 'people' },
				{ href: '/room/crates', label: t.host.control.crates.label, icon: 'host', control: 'crates' }
			]
		},
		{
			id: 'tv',
			title: a.group.tv,
			areas: [
				{ href: '/room/tv/lyrics', label: a.lyrics, icon: 'mic', control: 'settings' },
				{ href: '/room/tv/behind', label: t.room.behind.title, icon: 'bolt', control: 'settings' },
				{ href: '/room/tv/screen', label: a.onScreen, icon: 'qr', control: 'settings' },
				{ href: '/room/sound', label: a.sound, icon: 'guide', control: 'settings' },
				{ href: '/room/screens', label: t.host.control.screens.label, icon: 'browse', control: 'screens' }
			]
		}
	];
	if (!nav) return groups;
	return [
		{
			id: 'tonight',
			title: t.room.sheet.tonight,
			areas: [{ href: '/room', label: t.room.checks.heading, icon: 'check', control: null }]
		},
		...groups
	];
}

/** The page a Room settings path's Back goes to, one level up (C-04 §3.1): a crate's page to Crates, a person's to
 *  People, every other page to the hub. */
export function parentOf(path: string): string {
	if (path.startsWith('/room/crates/')) return '/room/crates';
	if (path.startsWith('/room/people/')) return '/room/people';
	return '/room';
}

/** C-23's page; the split view's Host group lists it (its row is the host row, RoomAreas). */
export const HOST_HREF = '/room/host';

/** The area row a path lights (`aria-current`): its own, or its parent's for a child page (C-13 lights Crates). */
export function areaOf(path: string): string {
	if (path === HOST_HREF) return path;
	const known = areaGroups(true).flatMap((g) => g.areas.map((x) => x.href));
	if (known.includes(path)) return path;
	const up = parentOf(path);
	return known.includes(up) ? up : '/room';
}
