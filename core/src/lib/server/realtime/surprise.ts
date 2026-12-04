// "Surprise song" (#1463): what each viewer is told about a hidden song. Everyone but its singer — other phones, the
// host, the TV — gets a stand-in: the turn's own stub id in place of the song's, and a stub Media named "Surprise
// song" that carries the song's readiness and nothing else (no title, artist, art, source, length or file refs), so
// rotation, On deck and "making" still read right and nothing leads back to the song. It is a per-viewer projection
// of every frame that names a song, applied at the one broadcast seam (server.ts) and the HTTP routes that list
// songs. See docs/SERVER.md, "Surprise song".

import {
	GATES,
	SURPRISE_TITLE,
	isHiddenSurprise,
	surpriseStubId,
	type Media,
	type QueueEntry,
	type QueueOp,
	type ServerEvent
} from '../../contract';

/** The stand-in's file ref. Truthy only so the stems gate reads as done; the TV never loads a stub (`isSurpriseStub`). */
const STUB_REF = 'surprise';

/** The hidden turns this viewer may not see: everyone's but their own. `viewer` undefined is a TV or a spectator. */
export function hiddenFrom(entries: readonly QueueEntry[], viewer: string | undefined): QueueEntry[] {
	return entries.filter((e) => isHiddenSurprise(e) && e.singerId !== viewer);
}

/** Songs a singer is making as a surprise whose turn has not landed yet: song id -> singer id. */
export type Holds = ReadonlyMap<string, string>;

/** How long a surprise's first `/api/process` holds its song back before the add arrives. */
export const SURPRISE_HOLD_MS = 120_000;

/**
 * Sing on an unmade song asks for it to be made BEFORE the turn exists (`processAndQueue`), so for that round trip no
 * entry says it is a surprise. The request says so instead: the song's progress is its singer's alone until the add
 * lands, or until the hold lapses (a refused add).
 */
export class SurpriseHolds {
	#held = new Map<string, { singerId: string; until: number }>();
	hold(mediaId: string, singerId: string, now: number): void {
		this.#held.set(mediaId, { singerId, until: now + SURPRISE_HOLD_MS });
	}
	live(now: number): Holds {
		const out = new Map<string, string>();
		for (const [id, h] of this.#held) {
			if (h.until > now) out.set(id, h.singerId);
			else this.#held.delete(id);
		}
		return out;
	}
}

/** Who sees what differs only by whose surprise it is, so this is the key a broadcast can share a frame under. */
export function viewKey(entries: readonly QueueEntry[], viewer: string | undefined, holds?: Holds): string {
	if (!viewer) return '';
	const mine = entries.some((e) => isHiddenSurprise(e) && e.singerId === viewer);
	return mine || [...(holds?.values() ?? [])].includes(viewer) ? viewer : '';
}

/** The stand-in for one hidden turn: the song's readiness, with every field that could name it left out. */
export function surpriseStub(entry: Pick<QueueEntry, 'id'>, media: Media | undefined): Media {
	const [stems, lyrics] = GATES.map((g) => !!media && g.done(media));
	return {
		id: surpriseStubId(entry.id),
		source: 'youtube',
		sourceRef: '',
		title: SURPRISE_TITLE,
		durationSec: 0,
		stemStatus: stems ? 'ready' : (media?.stemStatus ?? 'none'),
		instrumentalRef: stems ? STUB_REF : undefined,
		lyricsStatus: lyrics ? 'ready' : media?.lyricsStatus
	};
}

interface View {
	hidden: Map<string, QueueEntry>;
	/** Real media ids that only hidden turns name: their records and live status are not this viewer's to see. */
	secretMedia: Set<string>;
}

function viewOf(entries: readonly QueueEntry[], viewer: string | undefined, holds?: Holds): View {
	const hidden = new Map(hiddenFrom(entries, viewer).map((e) => [e.id, e]));
	const shown = new Set(entries.filter((e) => !hidden.has(e.id)).map((e) => e.mediaId));
	const held = [...(holds ?? [])].filter(([, singer]) => singer !== viewer).map(([id]) => id);
	const secretMedia = new Set([...[...hidden.values()].map((e) => e.mediaId), ...held].filter((id) => !shown.has(id)));
	return { hidden, secretMedia };
}

function maskEntry(e: QueueEntry, v: View): QueueEntry {
	return v.hidden.has(e.id) ? { ...e, mediaId: surpriseStubId(e.id) } : e;
}

function maskOp(op: QueueOp, v: View): QueueOp {
	if (op.op === 'add') return { ...op, entry: maskEntry(op.entry, v) };
	if (op.op === 'replace-media' && v.hidden.has(op.id)) return { ...op, mediaId: surpriseStubId(op.id) };
	return op;
}

/** A frame's entries and media as this viewer may see them: hidden turns point at their stubs. */
function maskList(
	entries: QueueEntry[],
	media: Media[] | undefined,
	v: View,
	mediaById: ReadonlyMap<string, Media>
): { entries: QueueEntry[]; media: Media[] | undefined } {
	if (!media) return { entries: entries.map((e) => maskEntry(e, v)), media };
	const stubs = entries.filter((e) => v.hidden.has(e.id)).map((e) => surpriseStub(e, mediaById.get(e.mediaId)));
	return {
		entries: entries.map((e) => maskEntry(e, v)),
		media: [...media.filter((m) => !v.secretMedia.has(m.id)), ...stubs]
	};
}

/**
 * `event` as `viewer` may see it, against the room's authoritative `entries`. One frame in, any number out: a song's
 * live status is re-addressed to each hidden turn's stub, and is not sent under the song's own id when only hidden
 * turns name it.
 */
export function redactFor(
	event: ServerEvent,
	entries: readonly QueueEntry[],
	viewer: string | undefined,
	mediaById: ReadonlyMap<string, Media>,
	holds?: Holds
): ServerEvent[] {
	const v = viewOf(entries, viewer, holds);
	if (!v.hidden.size && !v.secretMedia.size) return [event];
	switch (event.type) {
		case 'queue:patch': {
			const { patch } = event;
			const list = patch.entries
				? maskList(patch.entries, patch.media, v, mediaById)
				: { entries: undefined, media: patch.media };
			return [
				{
					type: 'queue:patch',
					patch: { ...patch, ops: patch.ops.map((op) => maskOp(op, v)), entries: list.entries, media: list.media }
				}
			];
		}
		case 'queue:sync': {
			const list = maskList(event.entries, event.media, v, mediaById);
			return [{ ...event, entries: list.entries, media: list.media }];
		}
		case 'nowplaying:changed':
			return [
				{
					...event,
					current: event.current && maskEntry(event.current, v),
					upNext: event.upNext && maskEntry(event.upNext, v)
				}
			];
		case 'media:status': {
			const out: ServerEvent[] = v.secretMedia.has(event.mediaId) ? [] : [event];
			for (const e of v.hidden.values()) {
				if (e.mediaId !== event.mediaId) continue;
				const stub = surpriseStub(e, mediaById.get(e.mediaId));
				out.push({ ...event, mediaId: stub.id, media: event.media && stub });
			}
			return out;
		}
		default:
			return [event];
	}
}

/** One room frame to many sockets, each as its viewer may see it, serialised once per distinct view. `pack` turns a
 *  view's events into the frames sent (server.ts wraps them in one D-01 delta, so an empty view still has its rev). */
export function fanOut(
	event: ServerEvent,
	entries: readonly QueueEntry[],
	mediaById: ReadonlyMap<string, Media>,
	sockets: Iterable<{ viewer: string | undefined; send: (frame: string) => void }>,
	holds?: Holds,
	pack: (events: ServerEvent[]) => string[] = (events) => events.map((f) => JSON.stringify(f))
): void {
	const byView = new Map<string, string[]>();
	for (const s of sockets) {
		const key = viewKey(entries, s.viewer, holds);
		let frames = byView.get(key);
		if (!frames) {
			frames = pack(redactFor(event, entries, key || undefined, mediaById, holds));
			byView.set(key, frames);
		}
		for (const f of frames) s.send(f);
	}
}

/** Song ids that only hidden turns name, for a list that shows no turns at all (`/api/search`'s recent picks). */
export function secretMediaFor(entries: readonly QueueEntry[], viewer: string | undefined, holds?: Holds): Set<string> {
	return viewOf(entries, viewer, holds).secretMedia;
}

/**
 * `/api/library` as `viewer` may see it: a song only hidden turns name is out of the ready catalog, and in flight it is
 * listed under each turn's stub (so the row still shows "making"), never under its own id.
 */
export function maskLibrary<P extends { media: Media }>(
	library: Media[],
	processing: P[],
	noMakerFailed: string[],
	entries: readonly QueueEntry[],
	viewer: string | undefined,
	mediaById: ReadonlyMap<string, Media>,
	holds?: Holds
): { library: Media[]; processing: P[]; noMakerFailed: string[] } {
	const v = viewOf(entries, viewer, holds);
	if (!v.hidden.size && !v.secretMedia.size) return { library, processing, noMakerFailed };
	const turnsOf = (mediaId: string) => [...v.hidden.values()].filter((e) => e.mediaId === mediaId);
	return {
		library: library.filter((m) => !v.secretMedia.has(m.id)),
		processing: processing.flatMap((p) => [
			...(v.secretMedia.has(p.media.id) ? [] : [p]),
			...turnsOf(p.media.id).map((e) => ({ ...p, media: surpriseStub(e, mediaById.get(e.mediaId)) }))
		]),
		noMakerFailed: noMakerFailed.flatMap((id) => [
			...(v.secretMedia.has(id) ? [] : [id]),
			...turnsOf(id).map((e) => surpriseStubId(e.id))
		])
	};
}
