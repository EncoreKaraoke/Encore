// NEW-05: the key and guide a singer set for a song, read only by their owner. See docs/SERVER.md#your-night.
import { eq, or } from 'drizzle-orm';
import type { DB } from '../db/index';
import { songPrefs } from '../db/schema';
import type { HistoryOwner } from '../nights/night-types';
import type { SongPrefs } from '../../contract/nights';

export class SongPrefsLog {
	#db: DB;
	constructor(db: DB) {
		this.#db = db;
	}

	#owns(owner: HistoryOwner) {
		const singer = eq(songPrefs.singerId, owner.singerId);
		return owner.personId ? or(singer, eq(songPrefs.personId, owner.personId)) : singer;
	}

	/** Every song the owner set, keyed by media id. A kept caller's row wins over tonight's singer's. */
	allFor(owner: HistoryOwner): Map<string, SongPrefs> {
		const rows = this.#db.select().from(songPrefs).where(this.#owns(owner)).all();
		const out = new Map<string, SongPrefs>();
		for (const r of [...rows].sort((a, b) => Number(a.personId !== null) - Number(b.personId !== null)))
			out.set(r.mediaId, { keyShift: r.keyShift, guideLevel: r.guideLevel });
		return out;
	}

	/** A kept caller's setting is the person's, so every phone of theirs has it; a guest's tonight's singer's. */
	set(owner: HistoryOwner, mediaId: string, prefs: SongPrefs, now: number): void {
		const home = owner.personId
			? { singerId: null, personId: owner.personId }
			: { singerId: owner.singerId, personId: null };
		const target = owner.personId ? [songPrefs.personId, songPrefs.mediaId] : [songPrefs.singerId, songPrefs.mediaId];
		this.#db
			.insert(songPrefs)
			.values({ ...home, mediaId, ...prefs, updatedAt: now })
			.onConflictDoUpdate({ target, set: { ...prefs, updatedAt: now } })
			.run();
	}
}
