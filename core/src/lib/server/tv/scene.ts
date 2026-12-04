// What the TV shows, decided on the server as a pure function of room state (03 D-21): the TV keeps no story logic, so
// a reload lands on the same scene (TV-44). Relative imports only: server.ts reaches this.

import type { TvScene } from '../../contract/state';

export interface SceneInput {
	/** Wall clock, ms. */
	now: number;
	/** People in the room with a live phone. */
	here: number;
	/** The host started the party (D-39); before that the TV invites people in. */
	started: boolean;
	/** The box can play: false while it is still starting up. */
	boxReady: boolean;
	/** The night was ended (D-39): the recap reel. */
	ended: boolean;
	/** The TV reported it may not play sound (`tv:audio`); a mirror of that report, never the server's guess. */
	audioBlocked: boolean;
	/** A T-08 test is running on this screen. */
	testing: boolean;
	/** The song on stage, or null between songs. */
	stage: { introEndsAt: number | null; songReady: boolean } | null;
	/** A between-songs card on show (phase change, featured crate, the night so far) and when it ends. */
	hold: { kind: 'phase' | 'featured' | 'so-far'; endsAt: number } | null;
}

/** The first rule that holds wins, from the screens that cover everything to the ones that fill a gap. */
export function scene(s: SceneInput): TvScene {
	if (s.ended) return 'finale';
	if (!s.boxReady) return 'waiting';
	if (s.audioBlocked) return 'tap-for-sound';
	if (s.testing) return 'test';
	if (s.stage) {
		if (!s.stage.songReady) return 'making';
		if (s.stage.introEndsAt !== null && s.now < s.stage.introEndsAt) return 'intro';
		return 'singing';
	}
	if (!s.started || s.here === 0) return 'attract';
	if (s.hold && s.now < s.hold.endsAt) return s.hold.kind;
	return 'lobby';
}
