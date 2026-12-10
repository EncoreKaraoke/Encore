// C-03 Sound and output: which test block shows, why Play waits, and the guide level's three steps. Pure, so
// unit-tested. See docs/FRONTEND.md#c-03-sound-and-output.
import type { Check, Now, RoomSettings, TvStatus } from '$lib/contract';
import { t } from '$lib/copy';

/** C-03 §4: the three guide steps and the room fraction each saves (G36). */
export const LEVEL = { off: 0, low: 0.35, high: 1 } as const;
export type GuideStep = keyof typeof LEVEL;

/** The step nearest a stored level, so a room on another value still shows one pressed. */
export function guideOf(level: number): GuideStep {
	const steps = Object.keys(LEVEL) as GuideStep[];
	return steps.reduce((a, b) => (Math.abs(LEVEL[b] - level) < Math.abs(LEVEL[a] - level) ? b : a));
}

export type TestBlock = 'playing' | 'ask' | 'no' | 'works' | 'unchecked';

/** How long Playing shows after this page's test: the TV's tone (`TONE_SEC`, src/lib/tv/tone.ts). The server goes
 *  from asked straight to Needs you, so the page holds Playing itself (#5126). */
export const PLAYING_MS = 2000;

/** C-03 §3: one block. Playing and Ask only follow a test from this page; another phone's answer moves it live.
 *  `playing`: this page's chime is still sounding. */
export function testBlock(
	check: Pick<Check, 'state'> | undefined,
	here: { tested: boolean; lastHeard: boolean | null; playing?: boolean }
): TestBlock {
	const state = check?.state;
	if (state === 'ready') return 'works';
	if (here.tested && (here.playing || state === 'checking')) return 'playing';
	// Answered here, before the room's patch lands: the answer's block, not Ask again.
	if (here.lastHeard !== null && state === 'needs-you') return here.lastHeard ? 'works' : 'no';
	if (here.tested && state === 'needs-you') return 'ask';
	if (here.lastHeard === false && state === 'not-ready') return 'no';
	return 'unchecked';
}

/** Is this page's last answer spent (#4936)? The check went Ready, the room picked another output (D-43: it tests
 *  again), or another phone played a test (Not ready → Needs you). The server's not-heard and untested read alike,
 *  so the answer can't be told from the state alone. */
export function answerSpent(
	prev: Check['state'] | undefined,
	next: Check['state'] | undefined,
	sameOutput: boolean
): boolean {
	return next === 'ready' || !sameOutput || (prev === 'not-ready' && next === 'needs-you');
}

/** Why Play a test sound waits, first reason wins (C-03 §5, §11); `undefined` when it can play. */
export function playBlocked(x: {
	offline: boolean;
	locked: boolean;
	tv: TvStatus;
	/** The TV check's own line (the server's sentence), said when no TV is paired. */
	tvLine: string | undefined;
	now: Pick<Now, 'state'> | null;
}): string | undefined {
	// Nothing is queued, so just the connection (#5127).
	if (x.offline) return t.state.conn.chip;
	if (x.locked) return t.room.sound.lockedReason;
	if (x.tv === 'reconnecting') return t.room.check.tv.down;
	if (x.tv === 'none') return x.tvLine ?? t.room.check.tv.down;
	// The chime would play over the singer (G38); the server refuses it too, `429 cooldown` `song-playing`.
	if (x.now && x.now.state !== 'failed') return t.room.sound.test.busy;
	return undefined;
}

/** The output in a sentence ("TV speakers", "soundbar", "box's speaker"; R4C-08). */
export const whereOf = (s: Pick<RoomSettings, 'audioOutput'> | null | undefined): string =>
	t.room.sound.out.where[s?.audioOutput ?? 'tv'];
