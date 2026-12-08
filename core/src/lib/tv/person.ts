// The TV's one way to turn a person the snapshot names into the view its chips take (#3840).
import type { TvSnapshot } from '$lib/contract';
import type { PersonView } from '$lib/party/types';

/** One person from the snapshot's people; `hostId` marks the room's host. Someone the TV doesn't know is `null`. */
export function personOf(people: TvSnapshot['people'], id: string | undefined, hostId?: string): PersonView | null {
	const p = id ? people[id] : undefined;
	if (!id || !p) return null;
	return {
		id,
		name: p.firstName,
		firstName: p.firstName,
		slot: p.slot,
		here: true,
		away: false,
		isHost: !!hostId && hostId === id,
		joinedAt: '',
		sungTonight: 0
	};
}

/** The host's id, as `personOf` takes it. */
export const hostIdOf = (tv: Pick<TvSnapshot, 'here'>): string | undefined => tv.here.host?.by.singerId;

/** `personOf` over a whole snapshot, the host marked. */
export const personIn = (tv: Pick<TvSnapshot, 'people' | 'here'>, id: string | undefined): PersonView | null =>
	personOf(tv.people, id, hostIdOf(tv));
