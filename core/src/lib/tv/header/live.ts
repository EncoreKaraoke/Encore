// ENC-NGTV-001 (next-gen tv.md §4 Header states): the live header states, from what the TV already has. T-06's band
// (`bandAt`, queue.ts) gives Couldn't play, Paused and Skipped; the socket gives Reconnecting and its retry; the room
// gives Last call and the songs left. `stateOf` (header.ts) then picks the one that shows. Pure.
import type { Band } from '../notices/queue';
import type { HeaderState } from './header';

export interface LiveInput {
	band: Band | null;
	/** The socket is down (any time offline; T-16 takes the screen after its 3 s, except mid-song). */
	offline: boolean;
	/** When PartyClient tries again (`link.retryAt`), ms since the epoch. */
	retryAt: number | null;
	now: number;
	lastCall: boolean;
	/** The turns still in line, for "N songs left". */
	left: number;
}

export function liveStates(i: LiveInput): HeaderState[] {
	const out: HeaderState[] = [];
	if (i.offline)
		out.push({ kind: 'offline', retryInSec: i.retryAt ? Math.max(0, Math.ceil((i.retryAt - i.now) / 1000)) : 0 });
	if (i.band?.kind === 'failed') out.push({ kind: 'couldnt-play', name: i.band.by?.firstName });
	if (i.band?.kind === 'paused') out.push({ kind: 'paused', by: i.band.by });
	if (i.band?.kind === 'skipped') out.push({ kind: 'skipped', by: i.band.by });
	if (i.lastCall) out.push({ kind: 'last-call', left: i.left });
	return out;
}
