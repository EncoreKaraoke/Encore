// What the TV shows, decided on the server as a pure function of room state (03 D-21): the TV keeps no story logic, so
// a reload lands on the same scene (TV-44). Relative imports only: server.ts reaches this.

import type {
	Phase,
	RecapTotals,
	TvLastSong,
	TvMaking,
	TvRecapCardKind,
	TvScene,
	TvScenePayload
} from '../../contract/state';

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
	/** The song on stage, or null between songs. `playing`: it plays on, not paused (the hub's `isPlaying`). */
	stage: { introEndsAt: number | null; songReady: boolean; playing?: boolean; intro?: boolean } | null;
	/** A between-songs card on show (phase change, featured crate, the night so far) and when it ends. A phase card
	 *  names the change. */
	hold: { kind: 'phase' | 'featured' | 'so-far'; endsAt: number; from?: Phase; to?: Phase } | null;
	/** T-05: nothing on stage, and the first turn in line is being made (or its making failed under 3 s ago). */
	making?: boolean;
}

/** What a scene's payload is built from, beyond `SceneInput` (D-47). Each is absent until its D-item feeds it. */
export interface PayloadFacts {
	/** T-05: the song being made for the turn on stage. */
	making?: TvMaking;
	/** T-02: the song that just ended. */
	last?: TvLastSong;
	/** T-12: when the reel started, and the night's totals its cards are drawn from. */
	reelStartedAt?: number;
	recap?: RecapTotals;
	/** Whom the TV can name (its `people`), for the cards that name someone. */
	named?: (singerId: string) => boolean;
	/** The phase now, for a phase card that names no change. */
	phase: Phase;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** T-12's cards, after dropping every card with nothing true to say (R4C-14), so the TV's "2 of 6" is the server's.
 *  `named`: whether the TV can name someone; Firsts with nobody it can name is dropped, not drawn empty (#5356). */
export function finaleCards(
	r: RecapTotals | undefined,
	named: (singerId: string) => boolean = () => true
): TvRecapCardKind[] {
	if (!r) return ['thanks'];
	const cards: TvRecapCardKind[] = [];
	if (r.songs > 0) cards.push('songs');
	// T-12 §4: a loudest moment nobody cheered says nothing true.
	if (r.loud && r.loud.cheers > 0) cards.push('loud');
	if (r.duets.length) cards.push('duet');
	if (r.firsts.some((p) => named(p.singerId))) cards.push('firsts');
	if (r.cheers > 0) cards.push('cheers');
	cards.push('thanks');
	return cards;
}

/** D-47: the scene's payload. Every hold is a server time, never a duration the TV counts from its own mount. */
export function scenePayload(sc: TvScene, s: SceneInput, f: PayloadFacts): TvScenePayload {
	switch (sc) {
		case 'intro':
			return { scene: 'intro', introEndsAt: iso(s.stage?.introEndsAt ?? s.now) };
		case 'singing':
			return { scene: 'singing' };
		case 'lobby':
			return { scene: 'lobby', ...(f.last && { last: f.last }) };
		case 'making':
			// With no jobs read (a fixture room), the card has no steps and no estimate.
			return {
				scene: 'making',
				making: f.making ?? { songId: '', title: '', artist: '', for: { singerId: '' }, steps: [], pct: 0 }
			};
		case 'featured':
		case 'so-far':
			return { scene: sc, endsAt: iso(s.hold?.endsAt ?? s.now) };
		case 'phase':
			return {
				scene: 'phase',
				endsAt: iso(s.hold?.endsAt ?? s.now),
				from: s.hold?.from ?? f.phase,
				to: s.hold?.to ?? f.phase
			};
		case 'finale':
			// The reel starts at the night's end (`RoomView.ended.at`, tv-snapshot.ts); `now` only when that is unknown.
			return { scene: 'finale', reelStartedAt: iso(f.reelStartedAt ?? s.now), cards: finaleCards(f.recap, f.named) };
		default:
			return { scene: sc };
	}
}

/** The first rule that holds wins, from the screens that cover everything to the ones that fill a gap. */
export function scene(s: SceneInput): TvScene {
	// D-23: a song with under 30 s left plays out after End now, so the stage stays up until it ends (#5355).
	if (s.ended && !s.stage?.playing) return 'finale';
	if (!s.boxReady) return 'waiting';
	if (s.audioBlocked) return 'tap-for-sound';
	// A song started inside T-08's window wins: the stage is never hidden behind the test (D-13).
	if (s.testing && !s.stage) return 'test';
	if (s.stage) {
		if (!s.stage.songReady) return 'making';
		// An intro held past its count (G-24's partner not ready, a night ending) is still one: "Here we go" holds (#5353).
		if (s.stage.intro || (s.stage.introEndsAt !== null && s.now < s.stage.introEndsAt)) return 'intro';
		return 'singing';
	}
	if (!s.started || s.here === 0) return 'attract';
	if (s.hold && s.now < s.hold.endsAt) return s.hold.kind;
	if (s.making) return 'making';
	return 'lobby';
}
