// D-13: the room's setup checks from their facts. Pure. `details` is the admin's technical line; a guest's copy has
// none (`forGuest`). Lines are H-04's sentences, composed here so every surface says the same. See
// docs/SERVER.md#setup-checks.
import { en } from '../../copy/en';
import { CHECK_IDS, isBoxCheck, type CheckId } from '../../contract/checks';
import type { Check, RoomView } from '../../contract/state';
import type { CheckMarks } from './repository';

/** untested: nobody played the chime yet; asked: it played, waiting for "Did you hear it?". */
export type SoundState = 'untested' | 'asked' | 'heard' | 'not-heard';

export interface CheckWorker {
	capabilities: string[];
	device?: string;
	notes: { code: string; text: string; detail?: string }[];
	/** When its lyrics check last answered. */
	lyricsAt?: number;
}

export interface CheckFacts {
	now: number;
	/** The room's TV's name, when it is open and holds the seat. */
	tvName: string | null;
	tvAudio: 'ok' | 'locked' | null;
	sound: SoundState;
	/** The address phones open, as people type it; null when the box has none phones can reach. */
	joinAddress: string | null;
	joinHttps: boolean;
	/** A phone on another machine joined at an address phones can open (#5273), so joining works without one declared. */
	remotePhone?: boolean;
	workers: CheckWorker[];
	/** Whether the fleet can make a song at the room's quality (`WorkerHub.canMake`). */
	canMake: boolean;
	/** The typical pick-to-ready, in minutes, when enough songs were made to say. */
	typicalMinutes: number | null;
	/** When someone last asked the karaoke maker to check again. */
	recheckAt: number | null;
	/** null when the volume could not be measured in time. */
	space: { freeBytes: number; songs: number } | null;
	lastPlayed: { title: string } | null;
	/** D-14: who an ask goes to, by name; null when no admin login exists. */
	adminName: string | null;
}

/** Below this many songs of room, the space check is not ready. */
export const ALMOST_FULL_SONGS = 10;
/** A recheck not answered by then reads not ready again. */
const RECHECK_ANSWER_MS = 2_000;

const c = en.room.check;
type Body = Omit<Check, 'id' | 'name' | 'box' | 'lastChecked' | 'hiddenForRoom' | 'askedAdmin'>;

const ready = (line: string, details?: string): Body => ({ state: 'ready', line, ...(details && { details }) });
const notReady = (line: string, more: Partial<Body> = {}): Body => ({ state: 'not-ready', line, ...more });
const joined = (lines: (string | undefined)[]) => lines.filter(Boolean).join(' ') || undefined;

function tv(f: CheckFacts): Body {
	if (f.tvName) return ready(c.tv.ok(f.tvName));
	return notReady(c.tv.not(f.joinAddress ?? 'this box'), { fix: { label: c.tv.fix, action: 'tv.pair' } });
}

function sound(f: CheckFacts): Body {
	// #5279: before the first chime nobody heard anything, so no "Did you hear it?" (lean) and the fix plays it.
	const first = f.sound === 'untested';
	const line = first ? '' : c.sound.not;
	const again = { fix: { label: first ? c.sound.first : c.sound.fix, action: 'sound.test' as const } };
	// No TV, nothing to ring: the chime answers 409 there (#5082), so the row offers no Play it again until one pairs.
	if (!f.tvName) return notReady(line);
	if (f.sound === 'heard') return ready(c.sound.ok);
	if (f.sound === 'asked')
		return { state: 'needs-you', line: c.sound.not, fix: { label: c.heard, action: 'sound.heard' } };
	const locked = f.tvAudio === 'locked' ? 'The TV needs one tap before it can play sound.' : undefined;
	return notReady(line, { ...again, ...(locked && { details: locked }) });
}

function join(f: CheckFacts): Body {
	// Lean: no line; the Not ready pill says it, and the phone opens `join.ask` under the row's Details.
	if (!f.joinAddress) return f.remotePhone ? ready(c.join.ok) : notReady('');
	return ready(c.join.ok, f.joinHttps ? undefined : c.join.detail);
}

function make(f: CheckFacts): Body {
	const notes = f.workers.flatMap((w) => w.notes);
	const note = (code: string) => notes.find((n) => n.code === code);
	if (f.workers.length === 0) return notReady(c.make.not, { details: c.make.detail });
	const gap = note('youtube-gap');
	if (!f.canMake) return notReady(c.make.not, { details: joined([c.make.detail, note('no-capabilities')?.text]) });
	if (gap || !f.workers.some((w) => w.capabilities.includes('fetch:ytdlp')))
		return notReady(c.make.not, { details: gap?.text ?? "The karaoke maker can't download from YouTube." });
	// Ready once a lyrics check answered after the last ask; until then (a moment at most) it is checking.
	const asked = f.recheckAt;
	const answered = asked === null || f.workers.some((w) => w.lyricsAt !== undefined && w.lyricsAt >= asked);
	if (!answered && f.now - asked! <= RECHECK_ANSWER_MS) return { state: 'checking', line: c.pill.checking };
	// Lyrics trouble still makes songs (with heard words), so it is the admin's to read, not a red check.
	const lost = note('lyrics-unreachable');
	const silent = answered
		? undefined
		: "The lyrics check didn't answer. If it stays that way, restart the karaoke maker.";
	const device = f.workers.find((w) => w.device)?.device;
	const min = f.typicalMinutes === null ? null : Math.max(1, Math.round(f.typicalMinutes));
	return ready(
		c.make.ok(min),
		joined([device && `Device: ${device}.`, lost && `${lost.text}${lost.detail ? ` (${lost.detail})` : ''}`, silent])
	);
}

function space(f: CheckFacts): Body {
	if (!f.space) return { state: 'checking', line: c.pill.checking };
	const gb = (f.space.freeBytes / 1e9).toFixed(1);
	return f.space.songs < ALMOST_FULL_SONGS ? notReady(c.space.not(gb)) : ready(c.space.ok(gb, f.space.songs));
}

function test(f: CheckFacts): Body {
	if (f.lastPlayed) return ready(c.test.ok(f.lastPlayed.title));
	// #5275: no fix button; a recheck can't play a song, so the row is soft and skippable until a song plays.
	return notReady('');
}

// shortcut: screens in step is D-41 (ENC-API-141); with one TV it is always ready, and the phone never lists it.
const screens = (): Body => ready('');

const BODY: Record<CheckId, (f: CheckFacts) => Body> = { tv, sound, join, make, space, screens, test };

const iso = (ms: number) => new Date(ms).toISOString();

/** Every check, in CHECK_IDS order. A mark only shows on a check that is not ready. */
export function buildChecks(f: CheckFacts, marks: Map<CheckId, CheckMarks>): Check[] {
	return CHECK_IDS.map((id) => {
		const body = BODY[id](f);
		const m = body.state === 'ready' ? undefined : marks.get(id);
		return {
			id,
			name: `room.check.${id}.name`,
			...body,
			box: isBoxCheck(id),
			...(m?.hidden && { hiddenForRoom: { by: m.hidden.by, at: iso(m.hidden.at) } }),
			...(m?.asked && { askedAdmin: { by: m.asked.by, at: iso(m.asked.at), admin: f.adminName } }),
			lastChecked: iso(f.now)
		};
	});
}

/** A guest's copy: no admin-only fields. */
export const forGuest = (checks: Check[]): Check[] => checks.map(({ details: _, ...rest }) => rest);

const BOX_KEY: Partial<Record<CheckId, RoomView['boxWarnings'][number]['key']>> = { make: 'maker', space: 'storage' };

/** The box problems the TV and the phone show as one calm line: not ready, not hidden for the room, with a sentence.
 *  The maker's line ("New songs are on hold") follows `canMake`, the hub's verdict that holds the songs, not the
 *  check: inside the hub's grace (a core restart, a worker redialling) the admin's check already says no maker, but
 *  nothing is held, so the room is told nothing until the verdict flips (WorkerHub `#verdict`). */
export function boxWarnings(checks: Check[], { canMake }: { canMake: boolean }): RoomView['boxWarnings'] {
	return checks.flatMap((ch) => {
		const key = BOX_KEY[ch.id];
		if (key === 'maker' && canMake) return [];
		return ch.box && key && ch.state !== 'ready' && !ch.hiddenForRoom ? [{ id: ch.id, key }] : [];
	});
}
