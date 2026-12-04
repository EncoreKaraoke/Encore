// D-32 on the new TV (#2587): a fixture room as the TV channel serves it. The door sends each TV socket the
// `TvSnapshot` the hub builds from it, and a `/tv?ui=next&at=` page paints from it first. Only a fixture build ever
// marks a request (dev/fixture-route.ts).
import type { RoomSnapshot, TvLastSong, TvMaking } from '../contract/state';
import type { SceneInput } from './tv/scene';

/** What a fixture says about the TV that the room does not hold (T-01's, T-02's and T-09's states). */
export interface FixtureTvFacts {
	/** `T-09/*`: the between-songs phase card on show, and when it ends (D-22). */
	hold?: SceneInput['hold'];
	/** `T-01/waiting`: the box is still starting, so the scene is `waiting`. */
	boxReady?: boolean;
	/** `T-01/expired`: the code before the rotation, still shown struck (D-19). */
	previousCode?: string;
	/** `T-02`: the song that just ended, for "Nice one" (the lobby scene's `last`). */
	last?: TvLastSong;
	/** `T-05`: the stage song's step rows and typical time, standing in for the box's jobs. */
	making?: Pick<TvMaking, 'steps' | 'usuallyMin'>;
}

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
