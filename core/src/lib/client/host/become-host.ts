// C-25 Become host?: the invite's countdown and its two answers (D-02, D-40) as outcomes the sheet acts on. Not
// optimistic, nothing queued offline. See docs/FRONTEND.md#c-25-become-host.
import { api, type ApiResult } from '$lib/party/api';
import type { HostState } from '$lib/contract/roles';

/** Whole seconds left, never below 0, by `nowMs` on core's clock (`party.serverNow()`, #3744). */
export const inviteLeftSec = (expiresAt: string, nowMs: number): number =>
	Math.max(0, Math.ceil((Date.parse(expiresAt) - nowMs) / 1000));

/** How close to `expiresAt` the server's own expiry may clear the invite (its timer, then the delta's trip). */
const EXPIRY_SLACK_MS = 2_000;

/** An invite gone from `MeView` while its sheet is open, at `nowMs` on core's clock: `expired` near its end (core's
 *  own expiry, so the sheet stays for its Expired view), `gone` earlier (cancelled, or answered on another phone),
 *  and `gone` whenever `iAmHost`: accepted on another phone, even in its last 2 s (the #3747 review). Core sends the
 *  host and the invite's end in one delta, so `iAmHost` is already true when the invite goes. */
export const openInviteGone = (expiresAt: string, nowMs: number, iAmHost: boolean): 'expired' | 'gone' =>
	!iAmHost && nowMs >= Date.parse(expiresAt) - EXPIRY_SLACK_MS ? 'expired' : 'gone';

/** An invite closed with × and not answered: still `waiting`, `expired` (the one toast), or `gone` with no toast
 *  because the host cancelled it, it was answered on another phone (`iAmHost` once accepted there), or a newer
 *  invite replaced it. */
export function closedInviteState(
	closed: { id: string; expiresAt: string },
	liveId: string | null,
	nowMs: number,
	iAmHost: boolean
): 'waiting' | 'expired' | 'gone' {
	const at = Date.parse(closed.expiresAt);
	if (liveId === closed.id) return nowMs >= at ? 'expired' : 'waiting';
	// No longer the live invite: the server's expiry clears it at `expiresAt`, anything earlier is not a timeout.
	return openInviteGone(closed.expiresAt, nowMs, iAmHost);
}

export type InviteOutcome =
	| { kind: 'accepted'; host: HostState }
	| { kind: 'declined' }
	/** 410: past the 2 minutes, or already settled. The sheet shows its Expired view. */
	| { kind: 'expired' }
	/** 409 stale, 403, 404: the inviter isn't host any more. The sheet closes with "{name}'s host invite expired." */
	| { kind: 'void' }
	| { kind: 'failed' };

type Post = <T>(path: string, body?: unknown) => Promise<ApiResult<T>>;

function outcomeOf(res: ApiResult<{ host?: HostState }>, answer: 'accept' | 'decline'): InviteOutcome {
	if (res.ok)
		return answer === 'accept' && res.data.host ? { kind: 'accepted', host: res.data.host } : { kind: 'declined' };
	if (res.code === 'invite_expired') return { kind: 'expired' };
	if (res.code === 'stale' || res.code === 'forbidden' || res.code === 'not_found') return { kind: 'void' };
	return { kind: 'failed' };
}

export async function answerInvite(id: string, answer: 'accept' | 'decline', post: Post = api.post) {
	const res = await post<{ host?: HostState }>(`/api/room/host/handover/${encodeURIComponent(id)}/${answer}`, {});
	return outcomeOf(res, answer);
}
