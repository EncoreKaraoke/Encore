// Who holds the room and what each control's lock says, read off the party. Pure, so the rules are unit-tested; a
// person's page renders them.
import { ROOM_CONTROLS, type HostState, type RoomControl } from '$lib/contract';
import { t } from '$lib/copy';
import { opensInMin, type RoomHost } from '$lib/client/drawer/controls';

export type HostCardView =
	| { kind: 'none' }
	| { kind: 'me'; line: string }
	| { kind: 'other'; title: string; name: string; quiet: string; line: string; ask: RoomControl | 'host' };

/** C-01 §4's Host row, as a person's page (C-11) draws it: Host controls for you ("{n} locked", else no
 *  helper), "{Name} is the host" for someone else, else Take host with no helper. Only yours opens `/room/host`; the
 *  other two open C-22 over the page. */
export function hostRowOf(
	who: RoomHost,
	locks: number
): { label: string; helper?: string; icon: 'host' | 'lock'; mine: boolean } {
	const s = t.room.sheet;
	if (who.kind === 'me')
		return { label: t.host.ctl.title, helper: locks ? s.nLocked(locks) : undefined, icon: 'host', mine: true };
	if (who.kind === 'other')
		return {
			label: s.otherHost(who.name),
			helper: s.otherHostHint(locks) + (who.quiet ? s.quietSuffix : ''),
			icon: 'lock',
			mine: false
		};
	return { label: t.host.take.yes, icon: 'host', mine: false };
}

/** The host's locks in ROOM_CONTROLS order; all 10, Key and guide included, under "Lock everything" (DL-BLD-318). */
export function locksOf(host: Pick<HostState, 'locks' | 'all'> | null): RoomControl[] {
	if (!host) return [];
	return ROOM_CONTROLS.filter((c) => host.all || host.locks.includes(c));
}

/** The host as it stands at `nowMs`. Past `opensAt` the quiet host's locks have lifted (D-02, server's
 *  `hostLocksOpen`): they keep host, nothing is locked, and there is no countdown to say until their phone is back
 *  (#4935, #5018). Every host row and card reads this, not the room's `host`. */
export function hostNow<H extends Pick<HostState, 'locks' | 'all' | 'away'>>(host: H | null, nowMs: number): H | null {
	if (!host?.away || nowMs < Date.parse(host.away.opensAt)) return host;
	return { ...host, locks: [], all: false, away: undefined };
}

export function hostCardOf(
	room: HostState | null,
	meId: string | undefined,
	nameOf: (singerId: string) => string,
	nowMs: number
): HostCardView {
	const host = hostNow(room, nowMs);
	if (!host) return { kind: 'none' };
	const locks = locksOf(host);
	const c = t.room.hostCard;
	if (host.by.singerId === meId)
		return { kind: 'me', line: locks.length ? c.meLocked(locks.length) : t.host.ctl.nothingLocked };
	const name = nameOf(host.by.singerId);
	const away = opensInMin(host.away, nowMs);
	return {
		kind: 'other',
		title: c.otherTitle(name),
		name,
		quiet: away === null ? '' : c.quiet(away),
		line: host.all ? t.host.locked.allPlate : locks.length ? c.lockedSome(locks) : t.host.ctl.nothingLocked,
		// "Ask Alex" asks about the first lock, else about being the host (D-40 `control`).
		ask: locks[0] ?? 'host'
	};
}
