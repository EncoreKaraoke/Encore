// The phone's one socket (AR-09, AR-18): (client) and (moment) both call connectParty(), and openParty hands the
// second call the first client, already open, so moving between the groups never redials. The page's one ops queue
// (AR-21 to AR-24) rides on it: acks and rejects settle its ops, a snapshot replays what waited offline, and C9's
// toasts send a line Undo through it.
import { openParty, type PartyClient } from '$lib/party/client';
import { createCoalescer } from '$lib/party/coalesce';
import { OpQueue } from '$lib/party/ops';
import { forgetRoomOps, QUEUE_KEY } from '$lib/party/op-store';
import { opWords } from './op-words';
import { forgetSessionPages } from '$lib/sw-policy';
import { party } from '$lib/party/store.svelte';
import { buzzYouUp } from '$lib/client/turn/buzz.svelte';
import { firstTelling } from '$lib/client/turn/you-up-told';
import { showUpBanner } from '$lib/client/turn/up-banner.svelte';
import { setUndoSender, toast } from '$lib/components/enc/toast/toast';
import { ownerToastOf } from '$lib/client/notices/ownerToast';
import { undoSender } from './undo-sender';
import { keepRemoved } from '$lib/client/moment/restored';
import {
	carryPending,
	forgetPlaylists,
	keepAfterRemoval,
	keptAfterRemoval,
	offlineNow,
	ownerOf,
	phoneOwner
} from '$lib/client/playlists/cache';
import { shamePopup } from '$lib/client/shame/shame.svelte';
import { t } from '$lib/copy';
import { goto, invalidateAll } from '$app/navigation';
import { onSessionChange } from '$lib/session-channel';
import { resolve } from '$app/paths';
import type { RoomNotice } from '$lib/contract/socket';
import type { PersonRef } from '$lib/contract/roles';
import { page } from '$app/state';
import { openSheet } from './history.svelte';
import { layout } from '$lib/client/layout.svelte';
import { noteBuild, opsSettled } from './build-reload';
import { ops, setOps } from './ops-queue';
import { returnRedial } from './redial-on-return';
import { HAND_OVER_SHEET, inviteAnswerToast } from '$lib/client/host/invite-answer';
import { askedToast, hostToast, openToast } from '$lib/client/host/lock-toasts';
import { controlOfOp } from '$lib/client/host/lock';
import { openLocked } from '$lib/client/host/locked.svelte';
import { declinedToast } from '$lib/client/duet/duet-toasts.svelte';
import { phasePromptEvent } from '$lib/client/room/phase-prompt.svelte';
import { tapOfflineSoon } from '$lib/components/enc/disclosure/tap-offline';

const HOST_CONTROLS = '/room/host';

/** The coalescer's window (01 §4.4). */
export const COALESCE_MS = 250;
const storage = () => (typeof localStorage === 'undefined' ? undefined : localStorage);

/** AR-31's guard, asked again: a session ended in another tab lands this one on `/join`; one changed makes it them. */
const recheck = () => void invalidateAll();
let socket: PartyClient | null = null;
/** `room.removed-you` came, so the socket's `left` close behind it is the removal's, not a session to re-ask. */
let removedNow = false;
/** The session changed under this tab: ask the guard again, and redial, since the open socket is the old session's. */
function sessionChanged(): void {
	recheck();
	redial();
}
/** One dial either way: an open client redials (`reconnectNow`); a closed one (a `left` close) is opened. Each is a
 *  no-op in the other state, so the order matters: `open()` first would dial and have `reconnectNow` drop that dial. */
function redial(): void {
	socket?.reconnectNow();
	socket?.open();
}
const onReturn = returnRedial({
	online: () => party.connection === 'online',
	sending: () => ops()?.sending ?? false,
	recheck,
	redial
});
let listening = false;
/** This page's last snapshot had a singer (`onSnapshot`). */
let hadSinger = false;
/** #996, one phone one singer: another tab's join or leave, and a tab coming to the front (for the message a frozen
 *  browser never delivered), ask the guard again. Once per page. */
function listenForSession(): void {
	if (listening || typeof document === 'undefined') return;
	listening = true;
	onSessionChange(sessionChanged);
	// Always a redial: the session cookie is httpOnly, so the page can't tell whether it changed while hidden.
	document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && onReturn.cameBack());
	// #4188: another tab wrote the offline queue from its own view; what this tab queued goes back if it was lost.
	window.addEventListener('storage', (e) => e.key === QUEUE_KEY && ops()?.storageChanged());
}

/** `holdOffline`: dev fixtures' `?offline=1` (01 §7.1); the page reads offline, so nothing waiting replays.
 *  `keepClock`: dev fixtures' `?clock=`; the page's pinned clock is the room's (PartyClient's `keepClock`). */
export function connectParty(holdOffline = false, keepClock = false): PartyClient {
	listenForSession();
	const client = openParty({
		role: 'phone',
		store: party,
		holdOffline,
		keepClock,
		coalesce: (apply) => createCoalescer(COALESCE_MS, apply),
		onYouUp: youUp,
		onRemovedYou: removedYou,
		onFrame: (f) => {
			if (inviteAnswerToast(f, nameOf, askSomeoneElse) || askedToast(f, nameOf) || phasePromptEvent(f)) return;
			void ops()?.onFrame(f);
			opsSettled();
			onReturn.afterFrame();
		},
		onSnapshot: () => {
			// #996: a snapshot that LOST this tab's singer is a session another tab (or the server) ended: AR-31's guard,
			// asked again, sends this tab to G-02's `/join`. Never for a tab that had none: the join page's own socket
			// would send a phone that just joined to `/` before its `?next=` (#2966 review).
			if (!party.me && hadSinger) recheck();
			hadSinger = !!party.me;
			// Whoever this phone is now: anyone else's playlist copies go (G-12, #2579 review).
			// Removed, and no one named since: your lists and waiting edits stay, a reload included (S-08, DL-OWN-21, #5416).
			if (ownerOf(party.me)) keepAfterRemoval(storage(), false);
			if (!keptAfterRemoval(storage())) forgetPlaylists(storage(), ownerOf(party.me));
			// A drop between `room.removed-you` and its close loses that close; this snapshot re-asked instead.
			removedNow = false;
			if (party.connection === 'online') void ops()?.replay();
		},
		// #996: the server closed this socket because the session left (another tab's Leave, or a request's): the guard,
		// asked again, sends this tab to `/join`.
		// A removal closes it the same way, right after `room.removed-you`: S-08 is on its way then, and the guard's
		// `/join` would cancel it.
		onBuild: noteBuild,
		onTerminal: (why) => {
			if (why !== 'left') return;
			if (removedNow) removedNow = false;
			else recheck();
		},
		// A short drop gets the missed deltas, not a snapshot (AR-20), so what waited offline goes on the open too.
		onOpen: () => party.connection === 'online' && ops()?.resume(),
		onDrop: () => {
			onReturn.dropped();
			ops()?.dropped();
		},
		onNotice: (n, mine) =>
			openToast(n, party.me?.singerId, nameOf) ||
			hostToast(n, party.me?.singerId, nameOf, page.url.pathname === resolve('/room/host')) ||
			declinedToast(n, mine) ||
			ownerToast(n, mine)
	});
	let queue = ops();
	queue ??= new OpQueue({
		client,
		store: party,
		// Playlist writes are the person's, kept across nights; offline before a snapshot, the one this phone last was.
		owner: () => (keptAfterRemoval(storage()) ? null : phoneOwner(party.me, storage(), offlineNow(party.connection))),
		// #4827: a replay unanswered twice drops the socket; the redial's open replays the queue in order.
		onStuck: () => client.reconnectNow(),
		storage: localStorage,
		// A toast that names the store's new state (G-05's place) waits out the delta batches behind its ack: the
		// server's per socket (D-02, 250 ms) and this page's (250 ms). The tick shows at once; the toast follows.
		settleMs: 2 * COALESCE_MS + 200,
		words: opWords,
		sink: {
			undo: (message, token, o) => toast.undo(message, { kind: 'line', token, onStage: party.now?.turnId ?? null }, o),
			fail: (message) => toast.fail(message),
			saved: (message, o) => toast.info(message, o),
			// The inverse is an op: offline, its Undo works only if the queue holds that op, else it waits (S-05 §6, #5019).
			inverse: (message, run, o, queues) =>
				toast.undo(message, { kind: 'local', run, ...(queues && { offline: true as const }) }, o),
			// C-24: a control locked under the op opens its sheet, once the op has rolled back.
			locked: (op) => {
				const control = controlOfOp(op, party.now?.turnId ?? null);
				if (control) openLocked(control);
				return !!control;
			},
			// D-49: the popup, never a toast. The title comes with the Add, a replayed one included; else the store's copy.
			banned: (shame, songId, title) =>
				void shamePopup.show({ shame, title: title || party.songs.get(songId)?.title || '' }),
			// S-01 §6 (#5348): the dimmed control's own toast, for a tap that came before it dimmed.
			offline: tapOfflineSoon
		}
	});
	setOps(queue);
	// G-13's retired store of waiting edits goes onto the queue once, ahead of any snapshot (#5315).
	queue.adopt(carryPending(storage()));
	setUndoSender(
		undoSender({
			line: (token) => queue.undo(token),
			onStage: () => party.now?.turnId ?? null,
			inLine: (turnId) => party.lineOrder.includes(turnId),
			locked: openLocked,
			fetch: (url, init) => fetch(url, init)
		})
	);
	socket = client;
	return client;
}

/** D-38: someone else took out or skipped your turn, so this phone, and only this one, says so once, without Undo. */
function ownerToast(n: RoomNotice, mine: ReadonlyMap<string, string>): void {
	const me = party.me?.singerId;
	const kind = me ? ownerToastOf(n, new Set(mine.keys()), me) : null;
	if (!kind) return;
	const by = party.people.get(n.by.singerId)?.firstName ?? t.state.someone;
	const title = party.songs.get(mine.get(n.turnId!) ?? '')?.title ?? '';
	// shortcut: a break skip's toast has no Undo here (G-24 §5 asks one for the intro and a solo); the skipper's phone
	// has it. Add one once this phone keeps the playhead from before the skip.
	toast.info(
		kind === 'removedYours'
			? t.notice.phone.removedYours(by, title)
			: kind === 'skippedGap'
				? t.notice.phone.skippedGap(by, n.what)
				: t.notice.phone.skippedYours(by)
	);
}

const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.state.someone;

/** C-23 §6: the declined toast's Ask someone else opens Hand over host on Host controls, as a shallow entry. */
async function askSomeoneElse(): Promise<void> {
	if (page.url.pathname !== HOST_CONTROLS) await goto(resolve(HOST_CONTROLS));
	openSheet('', HAND_OVER_SHEET);
}

/** G-24 §1.1: your turn starts (D-37, sent only to its singer and joined partner). The phone buzzes once and the You're
 *  up banner shows over whatever tab you're on, with no move to `/turn` (ENC-NGSH-003). On the wide canvas the band is
 *  the turn (ENC-NGW-004): the phone buzzes and the band grows where you are. NG-037 rule 3: a turn told up after the
 *  song playing (#6237) starts in that song's last seconds, which tells it here first (UpBanner); once per turn. */
export function youUp(turnId: string): void {
	if (!firstTelling(sessionStorage, turnId)) return;
	buzzYouUp(turnId);
	if (!TURN_PAGES.has(page.url.pathname) && !layout.canvas) showUpBanner(turnId);
}
/** Where your turn already shows: no banner over them. */
const TURN_PAGES = new Set(['/turn', '/now']);

/** D-24, S-08: someone took you out of the room, from wherever you are, `/turn` included. Who, the room's code and
 *  who you were are read now, while the store still has them; the moment replaces this entry (AR-30). */
function removedYou(by: PersonRef): void {
	// DL-OWN-21: only the session's pages and the room's waiting ops go; your playlists and their edits stay (#5416).
	forgetRoomOps(storage());
	void forgetSessionPages();
	removedNow = true;
	keepAfterRemoval(storage(), true);
	const name = party.people.get(by.singerId)?.firstName;
	const removed = { name, code: party.room?.code, singerId: party.me?.singerId };
	// Kept past a reload of /removed, so the remover's Undo is still recognised inside its window (#2471 review).
	if (removed.singerId) keepRemoved(sessionStorage, removed.singerId, Date.now());
	void goto(resolve('/removed'), { replaceState: true, state: { removed } });
}

/** The page's ops queue, once connectParty() has run; held in ops-queue.ts so session.ts's own imports can read it. */
export { ops };
