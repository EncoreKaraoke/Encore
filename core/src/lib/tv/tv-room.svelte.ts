// THE TV'S ROOM (#1655): the socket, and what the room says over it: the queue and its songs, who is here, the seat,
// a copy's clock and the server's playback commands. The page reads `room` and decides what the stage does. Call it
// while the page sets up: it registers a copy's ping.
import {
	TV_REMOVED_CLOSE_CODE,
	TV_RESCREEN_CLOSE_CODE,
	type ClientEvent,
	type Media,
	type PublicSinger,
	type ServerEvent,
	type TvBackgroundStyle,
	type TvShow,
	type UpForGrabsSong
} from '$lib/contract';
import { WsClient, type MinimalSocket } from '$lib/ws/client';
// legacy-entry, never legacy-adapter: that one brings the phone copy catalogue onto the TV (tv-bundle's denylist).
import { legacyEntries, type LegacyEntry } from '$lib/ws/legacy-entry';
import { ClockOffset, clientNow, type TvClock } from './copy-clock';
import { mergeCatalog, pruneLiveStatus, seedLiveStatus, syncLoudnessLevels } from './catalog';
import { tvScreenId } from './screen-id';
import type { GaplessController } from './gapless';

type MediaStatus = Extract<ServerEvent, { type: 'media:status' }>;

// A copy tells core how far it runs from the TV, for the host's Screens page: the latest measure, every 2 s at most.
const DRIFT_REPORT_MS = 2_000;
// A copy times its offset to core: a short burst on connect fills the min-RTT window, then one ping every 30 s.
const PING_BURST = 5;
const PING_BURST_GAP_MS = 250;
const PING_EVERY_MS = 30_000;

export function tvRoom(ctl: Pick<GaplessController, 'isBehind' | 'isCatchingUp'>) {
	// ONE `$state` object, not a class: its fields are the page's reads, with no accessor pair each (CLAIM 13's /tv).
	const room = $state({
		entries: [] as LegacyEntry[], // shim: legacy-adapter
		// The Maps are only ever replaced whole, and the assignment is what publishes them (see `apply`).
		/* eslint-disable svelte/prefer-svelte-reactivity */
		singers: new Map() as Map<string, PublicSinger>,
		mediaCatalog: new Map() as Map<string, Media>,
		// The last `media:status` per media — the lobby's ONLY use of it, so it never reaches the catalog or a playhead.
		liveStatus: new Map() as Map<string, MediaStatus>,
		/* eslint-enable svelte/prefer-svelte-reactivity */
		// Whether anything connected can make karaoke (`queue:sync`'s `canMake`), so the lobby says so before anyone
		// picks.
		canMake: true,
		// Up for grabs (`queue:sync`'s `upForGrabs`): absent means none, so every sync replaces it.
		grabs: [] as UpForGrabsSong[],
		// Singer ids with a live socket right now — NOT `singers`, which is every singer who ever joined.
		online: [] as string[],
		// In the room but unreachable (a locked phone). Greyed, never erased: a dropped socket is not a departure.
		away: [] as string[],
		// At PLAYBACK, not in the worker: a song's pulldown depends on the live library median, a property of the room's
		// whole catalog at play time. The server sends those levels on every sync (`loudnessLevelsOf`), because the
		// sync's media is only the queued songs.
		libraryLoudnessLevels: [] as number[],
		connected: false,
		// A screen the host removed, or one too many for the room: the socket is closed for good until it is opened again.
		shutOut: null as 'removed' | 'full' | null,
		// ONE TV PER ROOM: whether this screen holds the room's seat (`tv:seat`); null until the server says, which it
		// does on connect. A COPY (`false`) shows the same stage, muted and sending no telemetry, so it can neither end
		// the song nor move the playhead, and it offers "Make this the TV". Silent while null too, so a copy never blips
		// on load.
		seatMine: null as boolean | null,
		// Whether the seat's screen is live (`tv:seat`'s `tvOnline`), so a copy never points at a TV that is gone.
		tvOnline: true,
		// The room's TV, back mid-song: it takes the seat when this song ends (`tv:seat`'s `next`), and its chip says so.
		seatNext: false,
		// shim: legacy-adapter. Would "Make this the TV" take the seat (`tv:tap`, DL-BLD-65)? A copy hides it while not.
		canTap: true,
		// What this screen shows (`tv:show`), set by the host or a `?show=words` bookmark: the whole stage, or the words
		// alone, a singer's monitor. Only a copy mid-song shows words only. docs/FRONTEND.md#words-only.
		show: 'all' as TvShow,
		// A copy's view of the TV's clock: its last `tv:clock`, and its offset to core from `tv:ping`. See copy-clock.ts.
		tvClock: null as TvClock | null,
		offsetMs: null as number | null,
		// The server's playback commands (`playback:state`).
		isPlaying: true,
		seekSec: 0,
		// Bumped by every playback command but NEVER by position telemetry, so the seek effect can track it to re-take
		// its decision on a restart whose position equals the last one.
		seekRev: 0,
		// Per-song background override. null = use the room default (the resting state).
		backgroundOverride: null as TvBackgroundStyle | null,
		// Read raw, a null guide override is indistinguishable from "explicitly off" — the distinction that lets a room
		// default survive a song change.
		guideOverride: null as number | null,
		// Transpose in semitones, HONOURED by shifting pitch in the browser — no pre-rendered variant to 404 on.
		keyShift: 0
	});

	// The `rev` of the server's advance onto a song the TV had already started itself; see `apply`.
	let caughtUpRev = -1;
	const clockOffset = new ClockOffset();
	// The TV runs unattended for hours, so WsClient's watchdog for a socket that stops answering without firing
	// `close` matters most here.
	let ws: WsClient | undefined;
	let wasConnected = false;
	// Plain, not $state: only the seed reads it. The songs a frame has spoken for since the socket came back.
	let heardSinceReconnect: Set<string> | null = null;
	let driftSentAt = 0;

	const send = (e: ClientEvent, opts?: { quiet?: boolean }) => void ws?.send(e, opts);

	// D-37: the room's TV tells the server whether it can change a song's key, so phones disable the control with a
	// reason instead of offering one that does nothing. No `AudioWorklet` (a page not in a secure context) is no.
	$effect(() => {
		if (room.seatMine !== true || !room.connected) return;
		send({ type: 'tv:caps', canKey: typeof AudioWorkletNode !== 'undefined' }, { quiet: true });
	});

	$effect(() => {
		if (room.seatMine !== false || !room.connected) return;
		let sent = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const ping = () => {
			send({ type: 'tv:ping', t0: clientNow() }, { quiet: true });
			sent++;
			timer = setTimeout(ping, sent < PING_BURST ? PING_BURST_GAP_MS : PING_EVERY_MS);
		};
		ping();
		return () => clearTimeout(timer);
	});

	// What the room was already told before this TV loaded — above all `unservable`, which the server says once.
	// Best effort: without it the lobby is as before, and the next live status corrects it.
	// On a RE-connect the snapshot replaces what was held from before the drop, except what a frame has said since.
	// A read that a later re-connect overtook (a flapping socket) neither seeds nor clears: the later read owns the set,
	// as on the phone (RoomLink.refreshLibrary).
	const seedFromLibrary = (reconnect = false) => {
		const heard = heardSinceReconnect;
		const superseded = () => reconnect && heardSinceReconnect !== heard;
		return fetch('/api/library')
			.then((r) => (r.ok ? r.json() : null))
			.then((j) => {
				if (j && !superseded())
					room.liveStatus = seedLiveStatus(room.liveStatus, j.processing ?? [], j.noMakerFailed ?? [], {
						reconnect,
						heard: heard ?? undefined
					});
			})
			.catch(() => {})
			.finally(() => {
				if (reconnect && !superseded()) heardSinceReconnect = null;
			});
	};

	return {
		room,
		send,
		/** The socket, for the test chime. */
		socket: () => ws,

		/** Dials the room's socket; returns the close. `onShutOut` runs once the socket is shut for good, `onReconnect`
		 *  on each RE-connect, both before `connected` changes. */
		open(
			roomCode: string | null | undefined,
			onEvent: (e: ServerEvent) => void,
			{ onShutOut, onReconnect }: { onShutOut: () => void; onReconnect: () => void }
		): () => void {
			// A bookmarked `/tv?show=words` or `?show=board` asks for that layout; core keeps it only for a screen with
			// none yet.
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once, never rendered
			const asked = new URLSearchParams(location.search).get('show');
			const urlShow = asked === 'words' || asked === 'board' ? `&show=${asked}` : '';
			let screen = tvScreenId();
			ws = new WsClient({
				// ONE TV PER ROOM: `role=tv` plus the resolved room code. See docs/FRONTEND.md#the-tv-socket.
				url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=tv${roomCode ? `&room=${encodeURIComponent(roomCode)}` : ''}${urlShow}`,
				// The storage id is read per dial, so a reconnect after TV_RESCREEN_CLOSE_CODE sends the new one.
				connect: (url) => new WebSocket(screen ? `${url}&screen=${screen}` : url) as unknown as MinimalSocket,
				// The TV holds NO queue rev of its own — it never handles queue:patch and adopts each queue:sync
				// wholesale. -1, not 0, so EVERY patch reads as a gap and fetches a sync: with 0 the room's rev-1 patch was
				// the one it let through unread, so the first song queued after a boot never reached the TV lobby.
				getLastRev: () => -1,
				// shim: legacy-adapter. One screen too many hears a snapshot saying so (D-28, T-15), and Room > Screens can
				// reload a screen (`tv.reload`); neither rides in the `legacy` events.
				onFrame: (f) => {
					const frame = f as { t?: string; room?: { screen?: { status?: string } }; e?: { kind?: string } };
					// A removed screen's socket stays open (D-47): its snapshot says so, and this page stops and says who.
					const status = frame.t === 'snapshot' ? frame.room?.screen?.status : undefined;
					if ((status === 'too-many' || status === 'removed') && !room.shutOut) {
						room.shutOut = status === 'removed' ? 'removed' : 'full';
						onShutOut();
						ws?.close();
					}
					if (frame.t === 'event' && frame.e?.kind === 'tv.reload') location.reload();
				},
				onConnectionChange: (c, closeCode) => {
					// Removed by someone in the room: stop redialling and say so.
					if (closeCode === TV_REMOVED_CLOSE_CODE) {
						room.shutOut = 'removed';
						onShutOut();
						ws?.close();
					}
					// Another device sent this storage id too (a restored backup): this page takes a new one and redials.
					if (closeCode === TV_RESCREEN_CLOSE_CODE) screen = tvScreenId(undefined, true);
					// A RE-connect re-seeds: frames sent while the socket was down (a core restart) are lost, and the
					// lobby must say what a reload would.
					if (c && wasConnected) {
						// eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain bookkeeping, never rendered
						heardSinceReconnect = new Set();
						void seedFromLibrary(true);
						onReconnect();
					}
					if (c) wasConnected = true;
					room.connected = c;
				},
				onEvent
			});
			// Playback continues through a socket drop; WsClient only re-establishes the control channel.
			ws.open();
			void seedFromLibrary();
			return () => ws?.close();
		},

		/** Takes what the room holds from a frame. The page acts on the same frame around it. */
		apply(e: ServerEvent): void {
			if (e.type === 'tv:clock')
				room.tvClock = { entryId: e.entryId, positionSec: e.positionSec, serverAt: e.serverAt };
			if (e.type === 'tv:pong') {
				clockOffset.add(e.t0, e.serverAt, clientNow());
				room.offsetMs = clockOffset.offsetMs;
			}
			if (e.type === 'tv:show') room.show = e.show;
			if (e.type === 'tv:tap') room.canTap = e.canTap; // shim: legacy-adapter
			if (e.type === 'tv:seat') {
				room.seatMine = e.mine;
				room.tvOnline = e.tvOnline;
				room.seatNext = e.next;
			}
			if (e.type === 'queue:sync') {
				room.entries = legacyEntries(e.entries); // shim: legacy-adapter
				room.liveStatus = pruneLiveStatus(room.liveStatus, e.entries);
				// eslint-disable-next-line svelte/prefer-svelte-reactivity
				if (e.singers) room.singers = new Map(e.singers.map((s) => [s.id, s]));
				// The ONLY writer of `mediaCatalog`, and it takes a FULL server list, so no partial local edit is
				// expressible. That list is the QUEUED songs only. A song queued after this sync arrives with the NEXT one:
				// the gap resync every patch triggers (see `mergeCatalog`).
				if (e.media) room.mediaCatalog = mergeCatalog(room.mediaCatalog, e.media);
				room.libraryLoudnessLevels = syncLoudnessLevels(room.libraryLoudnessLevels, e);
				// An OMITTED `online` means "no info", not "nobody here", and must not blank a roster we hold.
				if (e.online) room.online = e.online;
				if (e.away) room.away = e.away;
				if (e.canMake !== undefined) room.canMake = e.canMake;
				room.grabs = e.upForGrabs ?? [];
			}
			if (e.type === 'singer:presence') {
				room.online = e.online;
				room.away = e.away;
			}
			// The same stale window as a stale `nowplaying:changed`: the old song's position would seek the next song to
			// where the finished one ended.
			if (e.type === 'playback:state' && !ctl.isBehind(e.state.currentEntryId)) {
				room.isPlaying = e.state.isPlaying;
				// The server advancing to the song the TV already started: its 0 is that start, and an exact 0 is a
				// restart that replays one round trip of the song. The fresh target must still land, because it is what
				// clears a held resume off the next song (docs/FRONTEND.md#wake-lock-and-reload-resume). NaN does both:
				// `seekPlan` and `resumeSeekTarget` refuse a non-finite target, so the held resume is cleared and nothing
				// seeks. Keyed on the frame's `rev`: the server can publish the same state twice, after the pair has
				// already ended the catch-up. Any other rev forgets it, so after a server restart (rev starts again at 0)
				// only a collision on the very first frame can reuse it.
				if (e.rev !== caughtUpRev) caughtUpRev = -1;
				if (ctl.isCatchingUp(e.state.currentEntryId)) caughtUpRev = e.rev;
				room.seekSec = e.rev === caughtUpRev ? Number.NaN : e.state.positionSec;
				room.seekRev = e.rev;
				room.backgroundOverride = e.state.background;
				room.guideOverride = e.state.guideLevel;
				room.keyShift = e.state.keyShift;
			}
			// NEVER writes the catalog: writing it from here is how a process for one song reached the playhead of
			// another. The READY flip is server-driven. The lobby's `liveStatus` is the one thing recorded, and nothing
			// on stage reads it.
			if (e.type === 'media:status') {
				// Copy-then-assign, as with `singers` below: the assignment is what publishes it.
				// eslint-disable-next-line svelte/prefer-svelte-reactivity
				room.liveStatus = new Map(room.liveStatus).set(e.mediaId, e);
				heardSinceReconnect?.add(e.mediaId);
			}
			// A JOIN after the initial sync would otherwise leave the lower-third saying "Someone" for a late joiner. A
			// rename arrives as a room `queue:sync` (D-34), which replaces the roster above.
			if (e.type === 'singer:joined') {
				// Copy-then-assign, not a `SvelteMap`: the `.set` lands on a Map nothing has read yet and the assignment
				// is what publishes it, so there is no missed update for a reactive Map to catch. Both writers of
				// `singers` — here and the `queue:sync` branch above — replace it wholesale, so a `SvelteMap` would only
				// add a second dependency layer under a `$state` that is already re-read on every reassignment.
				// eslint-disable-next-line svelte/prefer-svelte-reactivity
				room.singers = new Map(room.singers).set(e.singer.id, e.singer);
			}
			if (e.type === 'singer:left') {
				room.online = room.online.filter((id) => id !== e.singerId);
				room.away = room.away.filter((id) => id !== e.singerId);
			}
		},

		/** A copy's measured drift from the TV, reported at most every DRIFT_REPORT_MS. */
		reportDrift(ms: number): void {
			const now = clientNow();
			if (room.seatMine !== false || now - driftSentAt < DRIFT_REPORT_MS) return;
			driftSentAt = now;
			send({ type: 'tv:drift', ms }, { quiet: true });
		}
	};
}
