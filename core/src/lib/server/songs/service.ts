// "Download my data", read for one owner only. See docs/SERVER.md#playlists.

import type { EncoreApp } from '../app';
import type { HistoryOwner } from '../nights/repository';
import type { Slot } from '../../contract';

/** Everything Encore keeps about the caller, with no token or hash: name and colour, phones (kept only), playlists,
 *  song settings and turns. */
export function exportFor(app: EncoreApp, owner: HistoryOwner, me: { displayName: string; slot: Slot }) {
	const person = owner.personId ? app.people.byId(owner.personId) : null;
	const turns = app.nights.turnsFor(owner);
	const lists = app.playlists.listFor(owner);
	const items = app.playlists.itemsOf(lists.map((l) => l.id));
	return {
		exportedAt: new Date(app.now()).toISOString(),
		name: person?.displayName ?? me.displayName,
		slot: person?.slot ?? me.slot,
		kept: person !== null,
		phones: owner.personId ? app.people.devicesOf(owner.personId) : [],
		// Fields listed one by one, so no internal id (a playlist's, an item's) reaches the file.
		playlists: lists.map((l) => ({
			name: l.name,
			createdAt: l.createdAt,
			songs: items
				.filter((i) => i.playlistId === l.id)
				.map((i) => ({
					title: i.title,
					artist: i.artist,
					source: i.mediaRefSource,
					sourceRef: i.mediaRef,
					addedAt: i.addedAt
				}))
		})),
		// NEW-05: the key and guide saved per song, by title, as the turns name their song.
		songSettings: [...app.nights.prefs.allFor(owner)].map(([id, p]) => ({
			title: app.mediaById.get(id)?.title ?? null,
			keyShift: p.keyShift,
			guideLevel: p.guideLevel
		})),
		nights: app.nights.nightsFor(owner).map((n) => ({
			startedAt: n.startedAt,
			endedAt: n.endedAt,
			songs: n.songs,
			turns: turns
				.filter((t) => t.nightId === n.id)
				.map((t) => ({
					title: app.mediaById.get(t.mediaId)?.title ?? null,
					startedAt: t.startedAt,
					endedAt: t.endedAt,
					end: t.end,
					keyShift: t.keyShift,
					keyChanges: t.keyChanges,
					guideLevel: t.guideLevel,
					cheers: t.cheers
				}))
		}))
	};
}
