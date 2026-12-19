// H-05 (02 C1d, C1f; D-02, D-05, D-31): what the drawer's room controls read off the party store. Pure, so the rules
// are unit-tested; PartyNowCard and the client layout wire them.
import type { Capability } from '$lib/party/types';
import { othersMaySkip, ownsControl, type RoomControl, type TurnPart, type WhoCanSkip } from '$lib/contract';
import type { DrawerPart } from './snaps';

/** C-DRW-05, R3-05: opened at The line on a short screen, the card is one row until ▾. Only a song's card: nothing
 *  on and before the party starts, it stays whole (app.js `cmp`). */
export function cardCompact(o: { at: DrawerPart; on: boolean; expanded: boolean; innerHeight: number }): boolean {
	return o.at === 'line' && o.on && !o.expanded && o.innerHeight < 720;
}

/** §4 `cap(c)`: offline first, then nothing to control (nothing on, or the party not started), then the server's
 *  `canRoom` (D-02). `part`: the sender's in the song on stage, whose own controls no lock reaches (§5 Singing).
 *  `gap`: a skip of the intro or a solo, which a joined partner owns (#5676). */
export function capOf(
	control: RoomControl,
	o: {
		online: boolean;
		playing: boolean;
		started: boolean;
		part: TurnPart;
		caps: Partial<Record<RoomControl, Capability>>;
		gap?: boolean;
	}
): Capability {
	if (!o.online) return 'offline';
	if (!o.playing || !o.started) return 'none';
	if (ownsControl(control, o.part, { gap: o.gap })) return 'yes';
	return o.caps[control] ?? 'none';
}

/** §6: Skip on your own song asks to end it; under "Only the singer" (D-31) anyone else but the host is told the
 *  rule, and no op is sent; else it skips. */
export function skipActionOf(o: { mine: boolean; whoCanSkip?: WhoCanSkip; isHost: boolean }): 'end' | 'rule' | 'skip' {
	if (o.mine) return 'end';
	return othersMaySkip(o.whoCanSkip, o.isHost) ? 'skip' : 'rule';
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
