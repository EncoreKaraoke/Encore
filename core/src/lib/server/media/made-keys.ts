// The keys a `shift` job made ahead for queued singers (#4514): what a song may play pre-shifted, and the files
// that come with it. Trusted only while made from the instrumental the song plays now.
import { isPlayable, MAX_KEY_SHIFT, type MadeKey, type MadeKeys, type Media } from '../../contract';

const STEMS = 'derived/stems/';

/** A made file's name: `<mediaId>-<job tag>k{p|m}<n>-{instrumental|guidemix}.flac` (the worker's `key_tag`). */
function madeFileOf(mediaId: string, ref: unknown, role: 'instrumental' | 'guidemix'): ref is string {
	if (typeof ref !== 'string' || !ref.startsWith(`${STEMS}${mediaId}-`)) return false;
	return new RegExp(`^[0-9a-z]+k[pm][1-${MAX_KEY_SHIFT}]-${role}\\.flac$`).test(
		ref.slice(STEMS.length + mediaId.length + 1)
	);
}

const isKey = (k: unknown): k is number => Number.isInteger(k) && k !== 0 && Math.abs(k as number) <= MAX_KEY_SHIFT;

/** A completion's or a stored row's keys, READ rather than cast: each entry must name this song's own files, and
 *  the key must be one its name says. Anything else is dropped, never trusted. Undefined when nothing survives. */
export function parseMadeKeys(mediaId: string, raw: unknown): MadeKeys | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const { from, made } = raw as { from?: unknown; made?: unknown };
	if (typeof from !== 'string' || !Array.isArray(made)) return undefined;
	const byKey = new Map<number, MadeKey>();
	for (const m of made) {
		if (!m || typeof m !== 'object') continue;
		const { key, instrumental, guideMix } = m as Record<string, unknown>;
		if (!isKey(key)) continue;
		const inKey = (ref: string) => ref.includes(`k${key > 0 ? 'p' : 'm'}${Math.abs(key)}-`);
		const inst = madeFileOf(mediaId, instrumental, 'instrumental') && inKey(instrumental) ? { instrumental } : {};
		const mix = madeFileOf(mediaId, guideMix, 'guidemix') && inKey(guideMix) ? { guideMix } : {};
		if (inst.instrumental || mix.guideMix) byKey.set(key, { key, ...inst, ...mix });
	}
	return byKey.size > 0 ? { from, made: [...byKey.values()].sort((a, b) => a.key - b.key) } : undefined;
}

/** The song's made keys, only while made from the instrumental it plays now. */
export function liveMadeKeys(m: Pick<Media, 'instrumentalRef' | 'madeKeys'> | undefined): MadeKey[] {
	return m?.madeKeys && m.instrumentalRef && m.madeKeys.from === m.instrumentalRef ? m.madeKeys.made : [];
}

/** The made key a song plays at `key`, if it has the file the TV plays (`srcOf`): the key's guide mix when the song
 *  has one, else its instrumental. Undefined: the original files, shifted live. */
export function playableMadeKey(m: Media | undefined, key: number): MadeKey | undefined {
	if (!m || key === 0 || !isPlayable(m)) return undefined;
	const made = liveMadeKeys(m).find((k) => k.key === key);
	return made && (m.guideMixRef ? made.guideMix : made.instrumental) ? made : undefined;
}

/** A made key's files, whichever it has. */
export const refsOfKey = (k: MadeKey): string[] => [k.instrumental, k.guideMix].filter((r): r is string => !!r);

const refsOf = (made: readonly MadeKey[]) => made.flatMap(refsOfKey);

/** Every file the song's made keys name, stale ones included: retention and deletes must still see them. */
export function madeKeyRefsOf(m: Pick<Media, 'madeKeys'> | undefined): string[] {
	return refsOf(m?.madeKeys?.made ?? []);
}

/** The files of the keys the song may still play: what a sweep of unnamed stems must keep. */
export function liveMadeKeyRefsOf(m: Pick<Media, 'instrumentalRef' | 'madeKeys'> | undefined): string[] {
	return refsOf(liveMadeKeys(m));
}

/** Whether a stem file's tag (`stemTagOf`) is one a `shift` job tagged `jobTag` writes. */
export function isShiftTagOf(jobTag: string, fileTag: string): boolean {
	return fileTag.startsWith(`${jobTag}k`) && /^k[pm][1-9]$/.test(fileTag.slice(jobTag.length));
}

/** A shift completion folded into the song's keys: kept only if made from the instrumental it plays now, merged
 *  over the keys already made from it. Returns the files it displaced, which nothing names any more. */
export function applyMadeKeys(m: Media, done: MadeKeys | undefined): { applied: boolean; displaced: string[] } {
	if (!done || !m.instrumentalRef || done.from !== m.instrumentalRef) return { applied: false, displaced: [] };
	const before = madeKeyRefsOf(m);
	const keep = liveMadeKeys(m).filter((k) => !done.made.some((d) => d.key === k.key));
	m.madeKeys = { from: done.from, made: [...keep, ...done.made].sort((a, b) => a.key - b.key) };
	const now = new Set(madeKeyRefsOf(m));
	return { applied: true, displaced: before.filter((r) => !now.has(r)) };
}
