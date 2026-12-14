// C-01 Room settings: what the host card says (§4 Host card variants) and each area row's value (§4 Area list), read
// off the party. Pure, so the rules are unit-tested; HostCard and RoomAreas render them.
import { ROOM_CONTROLS, type HostState, type RoomControl, type RoomView } from '$lib/contract';
import { t } from '$lib/copy';
import { opensInMin, type RoomHost } from '$lib/client/drawer/controls';

export type HostCardView =
	| { kind: 'none' }
	| { kind: 'me'; line: string }
	| { kind: 'other'; title: string; name: string; quiet: string; line: string; ask: RoomControl | 'host' };

/** C-01 §4's Host row, in the hub and in the split view's area list: Host controls for you ("{n} locked", else no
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

/** The host's locks in ROOM_CONTROLS order, among the ones C-23 has a switch for; all nine under "Lock everything".
 *  shortcut: `sound` (#5674) is left out until #5674's UI part gives it a switch. */
export function locksOf(host: Pick<HostState, 'locks' | 'all'> | null): RoomControl[] {
	if (!host) return [];
	return ROOM_CONTROLS.filter((c) => c !== 'sound' && (host.all || host.locks.includes(c)));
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

/** A check that isn't ready, as an area row's tag (Sound and output, Screens). */
export type CheckTag = { variant: 'warn'; label: string } | null;

function checkTag(room: Pick<RoomView, 'checks'>, id: 'tv' | 'sound'): CheckTag {
	const c = room.checks.find((x) => x.id === id);
	if (!c || c.state === 'ready' || c.hiddenForRoom) return null;
	const p = t.room.check.pill;
	return {
		variant: 'warn',
		label: c.state === 'needs-you' ? p.needsYou : c.state === 'checking' ? p.checking : p.notReady
	};
}

export interface AreaValue {
	helper?: string;
	value?: string;
	tag?: { variant: 'warn' | 'ok'; label: string };
}

/** Each area row's helper, value and tag (C-01 §4 Area list), by href. */
export function areaValues(
	room: Pick<RoomView, 'settings' | 'phase' | 'phaseMode' | 'checks' | 'screens'>,
	people: { here: boolean; away: boolean }[],
	toFix: number,
	crates: number | null = null
): Record<string, AreaValue> {
	const a = t.room.areas;
	const s = room.settings;
	const here = people.filter((p) => p.here && !p.away).length;
	const away = people.filter((p) => p.away).length;
	const screens = room.screens.filter((x) => x.status !== 'removed');
	const behind = screens.filter((x) => x.sync === 'behind').length;
	const tv = checkTag(room, 'tv');
	const sound = checkTag(room, 'sound');
	return {
		'/room': {
			tag: toFix
				? { variant: 'warn', label: t.room.sheet.toFix(toFix) }
				: { variant: 'ok', label: t.room.check.pill.ready }
		},
		'/room/turns': { value: s.whoCanSkip === 'singer' ? a.skipSinger : a.skipAnyone },
		'/room/phases': {
			...(room.phaseMode === 'manual' && { helper: a.phasesManual }),
			value: a.phase(room.phase)
		},
		'/room/people': { value: a.peopleValue(here, away) },
		'/room/crates': crates === null ? {} : { value: String(crates) },
		'/room/tv/lyrics': {},
		'/room/tv/behind': { value: t.room.behind[s.tvBehind] },
		'/room/tv/screen': {},
		'/room/sound': sound ? { tag: sound } : { value: a.soundValue[s.audioOutput] },
		'/room/screens': {
			...(tv
				? { tag: tv }
				: behind
					? { tag: { variant: 'warn', label: a.outOfSync(behind) } }
					: { value: String(screens.length) })
		}
	};
}
