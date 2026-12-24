// SHARED TVS-06: which T- screen the new TV shows, from its snapshot and what only the page knows (its connection, its
// sound). Pure, so it is tested at every fixture moment. T-06 is never a screen: it is the band over whichever is up.
import type { TvScene, TvSnapshot } from '$lib/contract';
import type { TvShell } from './env';

export type TvScreenId =
	`T-${'01' | '02' | '03' | '04' | '05' | '07' | '08' | '09' | '10' | '11' | '12' | '13' | '14' | '15' | '16'}`;

/** What the page knows that the snapshot doesn't. */
export interface TvLocal {
	/** How long the socket has been offline, ms; 0 while online. */
	offlineMs: number;
	/** The page's own sound: blocked until a tap (T-07), or not known yet. */
	audio: 'ok' | 'blocked' | 'unknown';
	/** This page's player has ended (or failed) the song on stage: the snapshot may still say `playing` (#4952). */
	ended?: boolean;
}

/** T-16 waits this long offline (AR-25). */
export const OFFLINE_SCREEN_MS = 3_000;

const BY_SCENE: Record<TvScene, TvScreenId> = {
	attract: 'T-01',
	waiting: 'T-01',
	lobby: 'T-02',
	intro: 'T-03',
	singing: 'T-04',
	making: 'T-05',
	'tap-for-sound': 'T-07',
	test: 'T-08',
	phase: 'T-09',
	featured: 'T-10',
	'so-far': 'T-11',
	finale: 'T-12'
};

/** #4133: the screens a TV may reload on to move to a new build: the night's start and the moments between turns.
 *  Never an intro or a song (T-03, T-04), the finale, or a screen waiting for a tap (T-07). */
const QUIET: ReadonlySet<TvScreenId> = new Set(['T-01', 'T-02', 'T-09', 'T-10', 'T-11', 'T-16']);
/** A browser may block sound after a reload (T-07) with nobody at the TV to tap, so it reloads only before the night's
 *  first song or offline, never between turns, where a T-07 would stall the hand-off (#4151 review). */
const QUIET_BROWSER: ReadonlySet<TvScreenId> = new Set(['T-01', 'T-02', 'T-16']);

/** Whether `screen` is a quiet moment to reload on. A board or words copy (T-13, T-14) is quiet when its main is. */
export function quietToReload(tv: TvSnapshot, screen: TvScreenId, shell: TvShell): boolean {
	if (tv.now?.state === 'playing') return false;
	const quiet = shell === 'android' ? QUIET : QUIET_BROWSER;
	return quiet.has(screen === 'T-13' || screen === 'T-14' ? BY_SCENE[tv.scene] : screen);
}

export function screenOf(tv: TvSnapshot, local: TvLocal): TvScreenId {
	// Mid-song the room's TV keeps its stage up (its own "Reconnecting..." tag), and T-16 waits for its song to end
	// there (#4952). A copy plays no sound of its own, so it shows T-16 after the 3 s (#4954 ruling 1).
	// A paused song is still mid-song (T-04 §5, #5361).
	const onStage = tv.now?.state === 'playing' || tv.now?.state === 'paused' || tv.now?.state === 'instrumental';
	const singing = onStage && !local.ended && tv.screen.role === 'main' && !tv.screen.copy;
	// Next-gen tv.md §1 (#6052): offline Between keeps its screen, with the header's Reconnecting and the stage dim.
	const between = BY_SCENE[tv.scene] === 'T-02' && tv.screen.role === 'main' && tv.screen.status === 'ok';
	if (local.offlineMs > OFFLINE_SCREEN_MS && !singing && !between) return 'T-16';
	if (tv.screen.status !== 'ok') return 'T-15';
	// The finale plays no sound, so a TV reloaded on it shows the reel, not Tap for sound (#5361 nit 11).
	if (local.audio === 'blocked' && tv.scene !== 'finale' && tv.screen.role === 'main' && !tv.screen.copy) return 'T-07';
	if (tv.screen.role === 'board') return 'T-13';
	if (tv.screen.role === 'words') return 'T-14';
	// T-07 leaves on the press (DL-TV-21, #5263): with this page's sound working, the server's blocked flag is old news,
	// so the TV shows the intro, the stage or the room until the next snapshot brings the scene under it. A song still
	// in its intro is T-03's, never the stage's (#5352).
	// shortcut: T-05, T-09 and T-10 come one round trip later (their payload rides only with their scene); the server
	// would send the scene under T-07 to show them at once.
	if (tv.scene === 'tap-for-sound' && local.audio === 'ok')
		return tv.now
			? tv.now.state === 'intro'
				? 'T-03'
				: 'T-04'
			: tv.room.started && tv.here.count > 0
				? 'T-02'
				: 'T-01';
	return BY_SCENE[tv.scene];
}
