// The room's rules the socket handler used to hold (#5460): who is on stage, who counts tonight, who is told "You're
// up", what a cheer is capped at and when the quiet host's locks lift. Plain data in, plain data out; `ws/room.ts`
// reads the room, calls these and sends.
import { isWaiting } from '../../contract';
import type { PlaybackState, QueueEntry } from '../../contract/core/types';
import type { HostState, PersonRef } from '../../contract/roles';
import type { RoomNotice } from '../../contract/socket';
import type { Cheerer } from './cheers';

/** The turn on stage and who sings it: a joined duet partner is on stage too (D-07). */
export function onStageOf(
	entries: readonly QueueEntry[],
	playback: PlaybackState
): { turnId: string; singerIds: string[] } | null {
	const current = entries.find((e) => e.id === playback.currentEntryId);
	if (!current) return null;
	const partner = current.duet?.state === 'joined' ? current.partnerId : null;
	return { turnId: current.id, singerIds: partner ? [current.singerId, partner] : [current.singerId] };
}

/** A cheer counts up to the people here who are not singing (party.js `cap()`). */
export function cheerCap(here: readonly string[], onStage: { singerIds: string[] } | null): number {
	return here.filter((id) => !onStage?.singerIds.includes(id)).length;
}

/** A singer holds a stake in the room while any turn of theirs is still waiting or playing. */
export function hasPendingSongs(entries: readonly QueueEntry[], singerId: string): boolean {
	return entries.some((e) => e.singerId === singerId && (isWaiting(e) || e.status === 'playing'));
}

export interface Membership {
	here: string[];
	away: string[];
}

/** #4811: who counts tonight. A phone online through End the night's close is not one of tonight's, as
 *  `roomMembership` reads it; `closedAt` null is a night that never closed. */
export function tonightOf(
	all: Membership,
	closedAt: number | null,
	joinedAt: (id: string) => number | null
): Membership {
	const tonight = (id: string) => closedAt === null || (joinedAt(id) ?? closedAt) >= closedAt;
	return { here: all.here.filter(tonight), away: all.away.filter(tonight) };
}

export const sameMembership = (a: Membership, b: Membership): boolean =>
	a.here.join() === b.here.join() && a.away.join() === b.away.join();

/** The turn whose start is told "You're up" (D-37): in its intro, or started by the TV. */
export function youUpTurnOf(entries: readonly QueueEntry[], playback: PlaybackState): QueueEntry | undefined {
	const { introUntil, currentEntryId, startedId } = playback;
	const id = introUntil || startedId === currentEntryId ? currentEntryId : null;
	return id ? entries.find((x) => x.id === id) : undefined;
}

/** The people a turn's "You're up" goes to: its singer and a partner who accepted (`partnerId` is set only then). */
export const youUpPeople = (turn: QueueEntry): string[] => [turn.singerId, ...(turn.partnerId ? [turn.partnerId] : [])];

/** Who a cheer is from: one key per person (their person id once kept), whichever device taps, and a first name. */
export function cheererOf(s: { id: string; personId?: string | null; displayName: string }): Cheerer {
	const by: PersonRef = s.personId ? { singerId: s.id, personId: s.personId } : { singerId: s.id };
	return { key: s.personId ?? s.id, by, firstName: s.displayName.split(/\s+/)[0] ?? s.displayName };
}

/** D-02: the quiet host's locks lifting or coming back with their phone. `undefined` while nothing moved; else the
 *  notice to send, which is "Room controls are open." only when something was locked. */
export function locksEdge(
	host: HostState | null,
	open: boolean,
	wasOpen: boolean,
	now: number
): { notice: RoomNotice | null } | undefined {
	if (open === wasOpen) return undefined;
	const locked = !!host && (host.all || host.locks.length > 0);
	return {
		notice: open && locked && host ? { key: 'notice.open', by: host.by, at: new Date(now).toISOString() } : null
	};
}
