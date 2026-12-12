// The room's playback, read from the server, and transport commands sent from a phone's page. In world/ because
// actors.ts uses them as well as the audio probes, and CI's component filter (#4039) runs on world/ but not on specs/.
import { expect, type Page } from '@playwright/test';
import { HELLO } from './frames';
import type { Now } from '$lib/contract';

/** The authoritative playback state, read the way p4 read it: a `hello` over a raw socket, which needs no joined
 *  singer, answered with the room's snapshot; its `now` is null with nothing on stage. THROWS on the deadline — a
 *  missing answer is not a zero. */
export interface ServerPlayback {
	positionSec: number;
	/** `now.state` is `playing`: a song in its intro or paused is not. */
	isPlaying: boolean;
	/** The turn on stage (`now.turnId`). */
	currentEntryId: string | null;
	keyShift: number;
	guideLevel: number | null;
	/** `now.state`, null with nothing on stage. */
	stage: Now['state'] | null;
}

export function playbackOf(now: Now | null): ServerPlayback {
	return {
		positionSec: now?.positionSec ?? 0,
		stage: now?.state ?? null,
		isPlaying: now?.state === 'playing',
		currentEntryId: now?.turnId ?? null,
		keyShift: now?.keyShift ?? 0,
		guideLevel: now?.guideLevel ?? null
	};
}

export async function serverPlayback(
	baseURL: string,
	timeoutMs = 5_000
): Promise<{ state: ServerPlayback; rev: number }> {
	return new Promise((resolve, reject) => {
		// A phone with no cookie: a spectator, as `frames.ts`'s `serverRoom`.
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=phone`);
		let done = false;
		const finish = (fn: () => void) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			try {
				ws.close();
			} catch {
				/* already closing */
			}
			fn();
		};
		const timer = setTimeout(
			() => finish(() => reject(new Error(`no snapshot from ${baseURL} within ${timeoutMs}ms`))),
			timeoutMs
		);
		ws.onopen = () => ws.send(HELLO);
		ws.onmessage = (ev: MessageEvent) => {
			const f = JSON.parse(String(ev.data));
			if (f.t === 'snapshot') finish(() => resolve({ state: playbackOf(f.room.now), rev: f.rev }));
		};
		ws.onerror = () => finish(() => reject(new Error(`websocket error against ${baseURL}`)));
	});
}

/**
 * Send a transport command, as its D-05 playback op, from the PHONE's page, over a socket opened there: the server
 * rejects one from a socket with no session, and one opened inside the phone's context rides its cookie
 * so the singerId resolves at upgrade. ONE socket, kept on `window`, because a per-command handshake races
 * the client's own queue:sync.
 *
 * Used where the phone has no control for the command (`seek` has none at all) or where the control is the
 * subject of a DIFFERENT probe. A control that exists is clicked.
 */
export async function sendPlayerCommand(phone: Page, command: Record<string, unknown>): Promise<void> {
	// Since D-02 (#2332) a seek is the room's `playback` control like the rest, so any joined phone sends it as is.
	await phone.evaluate(async () => {
		const w = window as unknown as { probeWs?: WebSocket; probeCurrent?: string | null };
		if (w.probeWs && w.probeWs.readyState === WebSocket.OPEN) return;
		const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=phone`);
		// The socket FOLLOWS the current entry, because skip/restart/seek must name it (the server drops a stale one).
		// Resolved on the hello's snapshot, so the first command already knows what is playing.
		await new Promise<void>((resolve, reject) => {
			ws.onmessage = (ev) => {
				const f = JSON.parse(String(ev.data));
				if (f.t === 'snapshot') {
					w.probeCurrent = f.room.now?.turnId ?? null;
					resolve();
				} else if (f.t === 'delta')
					for (const d of f.d) if (d.type === 'playback') w.probeCurrent = d.now?.turnId ?? null;
			};
			ws.onopen = () => ws.send(JSON.stringify({ t: 'hello' }));
			ws.onerror = () => reject(new Error('the probe socket would not open from the phone page'));
		});
		w.probeWs = ws;
	});
	const op = playbackOpFor(command);
	if (!op) return;
	await phone.evaluate(
		({ op, current }) => {
			const w = window as unknown as { probeWs: WebSocket; probeCurrent?: string | null };
			const named = op.turnId === current ? { ...op, turnId: w.probeCurrent } : op;
			w.probeWs.send(JSON.stringify({ t: 'cmd', opId: crypto.randomUUID(), op: named }));
		},
		{ op, current: CURRENT }
	);
}

/**
 * Wait for the song on stage to play. With no TV a song comes on stage held at its start (#5513), so `phone` (its
 * singer, or the host) sends Start once it is held there.
 */
export async function startStage(phone: Page): Promise<void> {
	const origin = new URL(phone.url()).origin;
	let sent = false;
	const playing = async () => {
		const { state } = await serverPlayback(origin);
		if (state.stage === 'intro' && !sent) {
			sent = true;
			await sendPlayerCommand(phone, { cmd: 'play' });
		}
		return state.isPlaying;
	};
	await expect.poll(playing, { timeout: 15_000, message: 'the song never started' }).toBe(true);
}

/**
 * Once the room's song is playing, pause it from this phone and wait for the room to say so. With no TV to report,
 * a playing song ends on the room's own clock 2 s past its length (#4597): a spec that needs the song kept on stage
 * for longer than the demo track runs, and opens no TV, holds it here.
 */
export async function holdStage(phone: Page): Promise<void> {
	const origin = new URL(phone.url()).origin;
	const playing = async () => (await serverPlayback(origin)).state.isPlaying;
	await startStage(phone);
	await sendPlayerCommand(phone, { cmd: 'pause' });
	await expect.poll(playing, { timeout: 10_000, message: 'the song never paused' }).toBe(false);
}

/** Stands for the song on now, filled in on the page from what the probe socket last heard. */
const CURRENT = '@current';

/** An old transport command as D-05's playback op, naming `CURRENT` where it names no turn. None for
 *  `background`, which has no op. */
export function playbackOpFor(c: Record<string, unknown>): Record<string, unknown> | null {
	const turnId = typeof c.entryId === 'string' ? c.entryId : CURRENT;
	switch (c.cmd) {
		case 'play':
			return { op: 'play.resume' };
		case 'pause':
			return { op: 'play.pause' };
		case 'restart':
			return { op: 'play.restart' };
		case 'skip':
			return { op: 'play.skip', turnId };
		case 'seek':
			return { op: 'play.seek', turnId, toSec: c.positionSec };
		case 'key':
			return { op: 'play.key', turnId, keyShift: c.semitones };
		case 'guide':
			return { op: 'play.guide', turnId, level: c.level };
		default:
			return null;
	}
}
