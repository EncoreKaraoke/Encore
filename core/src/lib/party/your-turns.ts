// Every turn that has been yours this phone's session, turn id → song id (D-38's owner toast): a notice can outrun
// the delta that removed the turn it names. Ids are never reused, so it only grows, until the room is someone else's.
import type { PartyStore } from './store.svelte';

export class YourTurns {
	readonly mine = new Map<string, string>();

	/** Adds the turns that are yours right now, the one on stage included. */
	remember({ me, turns, now }: PartyStore): void {
		if (!me) return;
		for (const t of turns.values()) if (t.mine) this.mine.set(t.id, t.songId);
		if (now && (now.singer.singerId === me.singerId || now.partner?.singerId === me.singerId))
			this.mine.set(now.turnId, now.songId);
	}

	/** Another person's room (a join, another tab's session): the turns that were yours are not any more. */
	forget(): void {
		this.mine.clear();
	}
}
