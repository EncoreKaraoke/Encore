// The Room settings areas (C-01 §4) as the hub lists them, and where a Room settings page's Back goes. Pure, so
// unit-tested. Only the rows that open a page are here, label and icon; the hub adds Tonight's moments, The box, the
// helpers and the values.
import type { RoomControl } from '$lib/contract';
import { t } from '$lib/copy';

export type AreaIcon = 'queue' | 'moon' | 'people' | 'host' | 'mic' | 'bolt' | 'qr' | 'guide' | 'browse';

export interface Area {
	href: string;
	label: string;
	icon: AreaIcon;
	/** The lock that gates its page (03 §1.5); its row reads "Locked" while that is locked. */
	control: RoomControl | null;
}

export interface AreaGroup {
	id: 'party' | 'tv';
	title: string;
	areas: Area[];
}

const a = t.room.areas;

export function areaGroups(): AreaGroup[] {
	return [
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
}

/** The page a Room settings path's Back goes to, one level up (C-04 §3.1): a crate's page to Crates, a person's to
 *  People, every other page to the hub. */
export function parentOf(path: string): string {
	if (path.startsWith('/room/crates/')) return '/room/crates';
	if (path.startsWith('/room/people/')) return '/room/people';
	return '/room';
}
