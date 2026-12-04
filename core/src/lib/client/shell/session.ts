// The phone's one socket (AR-09, AR-18): (client) and (moment) both call connectParty(), and openParty hands the
// second call the first client, already open, so moving between the groups never redials. The page's one ops queue
// (AR-21 to AR-24) rides on it: acks and rejects settle its ops, a snapshot replays what waited offline, and C9's
// toasts send a line Undo through it.
import { openParty, type PartyClient } from '$lib/party/client';
import { createCoalescer } from '$lib/party/coalesce';
import { OpQueue } from '$lib/party/ops';
import { party } from '$lib/party/store.svelte';
import { buzzYouUp } from '$lib/client/turn/buzz.svelte';
import { setUndoSender, toast } from '$lib/components/enc/toast/toast';
import { ownerToastOf } from '$lib/client/notices/ownerToast';
import { t } from '$lib/copy';
import type { RoomNotice } from '$lib/contract/socket';

/** The coalescer's window (01 §4.4). */
const COALESCE_MS = 250;

let queue: OpQueue | null = null;

/** `holdOffline`: dev fixtures' `?offline=1` (01 §7.1); the page reads offline, so nothing waiting replays. */
export function connectParty(holdOffline = false): PartyClient {
	const client = openParty({
		role: 'phone',
		store: party,
		holdOffline,
		coalesce: (apply) => createCoalescer(COALESCE_MS, apply),
		onYouUp: buzzYouUp,
		onFrame: (f) => void queue?.onFrame(f),
		onSnapshot: () => party.connection === 'online' && queue?.replay(),
		onNotice: ownerToast
	});
	queue ??= new OpQueue({
		client,
		store: party,
		storage: localStorage,
		sink: {
			undo: (message, token) => toast.undo(message, { kind: 'line', token }),
			fail: (message) => toast.fail(message),
			saved: (message) => toast.info(message)
		}
	});
	// shortcut: only the line's Undo goes through the socket; the HTTP restores join with their screens. Until then
	// theirs rejects, which shows the toast's failed state.
	setUndoSender(async (op) => {
		if (op.kind !== 'line') throw new Error(`no ${op.kind} undo yet`);
		return queue!.undo(op.token);
	});
	return client;
}

/** D-38: someone else took out or skipped your turn, so this phone, and only this one, says so once, without Undo. */
function ownerToast(n: RoomNotice, mine: ReadonlyMap<string, string>): void {
	const me = party.me?.singerId;
	const kind = me ? ownerToastOf(n, new Set(mine.keys()), me) : null;
	if (!kind) return;
	const by = party.people.get(n.by.singerId)?.firstName ?? t.state.someone;
	const title = party.songs.get(mine.get(n.turnId!) ?? '')?.title ?? '';
	toast.info(kind === 'removedYours' ? t.notice.phone.removedYours(by, title) : t.notice.phone.skippedYours(by));
}

/** The page's ops queue, once connectParty() has run. */
export const ops = (): OpQueue | null => queue;
