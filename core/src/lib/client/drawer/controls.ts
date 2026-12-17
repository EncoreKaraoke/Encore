// H-05 (02 C1d, C1f; D-02, D-05, D-31): what the drawer's room controls read off the party store. Pure, so the rules
// are unit-tested; PartyNowCard and the client layout wire them.
import type { Capability } from '$lib/party/types';
import type { RoomControl } from '$lib/contract';
import type { DrawerPart } from './snaps';

/** C-DRW-05, R3-05: opened at The line on a short or large-text screen, the card is one row until ▾. Only a song's
 *  card: nothing on and before the party starts, it stays whole (app.js `cmp`). */
export function cardCompact(o: {
	at: DrawerPart;
	on: boolean;
	expanded: boolean;
	innerHeight: number;
	textSize: number;
}): boolean {
	return o.at === 'line' && o.on && !o.expanded && (o.innerHeight < 720 || o.textSize >= 130);
}

/** §4 `cap(c)`: offline first, then nothing to control (nothing on, or the party not started), then the server's
 *  `canRoom` (D-02). Your own song's Restart and Pause are always yours (§5 Singing). */
export function capOf(
	control: RoomControl,
	o: {
		online: boolean;
		playing: boolean;
		started: boolean;
		mine: boolean;
		caps: Partial<Record<RoomControl, Capability>>;
	}
): Capability {
	if (!o.online) return 'offline';
	if (!o.playing || !o.started) return 'none';
	// Your own key and guide too (DL-BLD-184; a joined partner's as well, DL-BLD-188, so the caller passes `mine`).
	if (o.mine && (control === 'playback' || control === 'sound')) return 'yes';
	return o.caps[control] ?? 'none';
}

/** §6: Skip on your own song asks to end it; under "Only the singer" (D-31) anyone else but the host is told the
 *  rule, and no op is sent; else it skips. */
export function skipActionOf(o: {
	mine: boolean;
	whoCanSkip?: 'everyone' | 'singer';
	isHost: boolean;
}): 'end' | 'rule' | 'skip' {
	if (o.mine) return 'end';
	return o.whoCanSkip === 'singer' && !o.isHost ? 'rule' : 'skip';
}

/** §5 Host away: whole minutes until a quiet host's locks lift (at least 1), or null when the host isn't away. */
export function opensInMin(away: { opensAt: string } | undefined, nowMs: number): number | null {
	if (!away) return null;
	return Math.max(1, Math.ceil((Date.parse(away.opensAt) - nowMs) / 60_000));
}

/** The Room sheet's host row (C1f): you, someone else (with a quiet phone), or nobody. */
export type RoomHost = { kind: 'me' } | { kind: 'other'; name: string; quiet: boolean } | { kind: 'none' };
export function hostStateOf(
	host: { by: { singerId: string }; away?: unknown } | null | undefined,
	me: string | undefined,
	nameOf: (id: string) => string
): RoomHost {
	if (!host) return { kind: 'none' };
	if (host.by.singerId === me) return { kind: 'me' };
	return { kind: 'other', name: nameOf(host.by.singerId), quiet: !!host.away };
}
