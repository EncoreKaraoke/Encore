// D-32 on the new TV (#2587): a fixture room as the TV channel serves it. The door sends each TV socket the
// `TvSnapshot` the hub builds from it, and a `/tv?at=` page paints from it first. Only a fixture build ever
// marks a request (dev/fixture-route.ts).
import type {
	RoomSnapshot,
	TvFeaturedCrate,
	TvIdea,
	TvLastSong,
	TvMaking,
	TvNotice,
	TvScreenState
} from '../contract/state';
import type { TvExtrasMap } from '../contract/tv-extras';
import type { SceneInput } from './tv/scene';

/** What a fixture says about the TV that the room does not hold (T-01's, T-02's, T-08's, T-09's and T-10's states). */
export interface FixtureTvFacts {
	/** `T-08`: a test tone waiting for its answer (D-13). */
	testing?: boolean;
	/** `T-09/*`, `T-10`: the between-songs card on show, and when it ends (D-21). */
	hold?: SceneInput['hold'];
	/** `T-10`: the featured crate as the server sends it (D-47), its songs already filtered. */
	featuredCrate?: TvFeaturedCrate;
	/** `T-01/waiting`: the box is still starting, so the scene is `waiting`. */
	boxReady?: boolean;
	/** `T-01/expired`: the code before the rotation, still shown struck (D-19). */
	previousCode?: string;
	/** `T-02`: the song that just ended, for "Nice one" (the lobby scene's `last`). */
	last?: TvLastSong;
	/** `T-06/*`: the live notices the fixture's TV is sent, standing in for the hub's (a skip, a song that failed). */
	notices?: TvNotice[];
	/** `T-05`: the stage song's step rows and wait, standing in for the box's jobs. */
	making?: Pick<TvMaking, 'steps' | 'readyMin'>;
	/** `role=board|words` (D-47): the screen T-13 or T-14 is, named "Kitchen" as a host would name it (D-41). */
	role?: 'board' | 'words';
	/** `screen=removed|too-many` (D-47): the screen shut out (T-15), who took it out, or the cap it is over. */
	shutOut?: Pick<TvScreenState, 'status' | 'removedBy'> & Partial<Pick<TvScreenState, 'limit'>>;
	/** T-04: when the fixture loaded (ms). The song on stage plays on from it, so the stage moves; the moment's own
	 *  `positionAt` is on the party's night, which may be later than the clock. */
	loadedAt?: number;
	/** T-04: the song on stage has lyrics (the door serves them, `fixtureLyricDoc`); false for `T-04/nolyrics`. */
	lyrics?: boolean;
	/** `T-04/key-made` (#5645): the song on stage plays the file a worker made in this key. */
	bakedKey?: number;
	/** `T-03/*`: when the stage song's intro countdown ends, ms. */
	introEndsAt?: number;
	/** `extras=<key,key>|all|none` (D-48, AR-49): the effective map this fixture's TV gets, never the box's switches. */
	extras?: TvExtrasMap;
}

/** T-02's Up for grabs in a fixture room (#3855): its ready songs nobody has in the line or on stage, in the room's
 *  order, as a live room's pick would offer them, each with the live pick's reason (#4302). */
export function fixtureIdeasOf(room: Pick<RoomSnapshot, 'songs' | 'turns' | 'now'>): TvIdea[] {
	const taken = new Set([room.now?.songId, ...room.turns.map((x) => x.songId)]);
	return room.songs
		.filter((s) => s.state === 'ready' && !taken.has(s.id))
		.map((s) => ({ ...s, why: 'roomLoves' as const }));
}

/** T-04: where a fixture's song on stage plays from. Nothing is served there: a spec routes it to a tone it writes
 *  (tests/playwright/world/audio.ts), so what the room hears is known to the hertz. */
export const FIXTURE_STAGE_AUDIO = '/media/fixture/stage.wav';
/** `T-04/key-made` (#5645): the same song's file in the key a worker made, routed the same way. */
export const FIXTURE_STAGE_AUDIO_MADE = '/media/fixture/stage-made.wav';

export interface FixtureTv {
	epoch: string;
	rev: number;
	room: RoomSnapshot;
	facts: FixtureTvFacts;
}

type TvLocals = { fixtureTv?: FixtureTv };

export function markFixtureTv(locals: object, f: FixtureTv): void {
	(locals as TvLocals).fixtureTv = f;
}

export const fixtureTv = (locals: object): FixtureTv | undefined => (locals as TvLocals).fixtureTv;
