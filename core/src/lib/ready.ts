// Ready for tonight (proposal 39): the six rows the host checks before guests arrive. Shared by the route that
// computes them and the page that draws them, so the two agree on every word. See docs/SERVER.md#ready-for-tonight.

export type ReadyRowId = 'tv' | 'sound' | 'maker' | 'youtube' | 'lyrics' | 'room';

/** `amber`: works, but slow. `wait`: asked, not answered yet. Only `green` says a check passed. */
export type ReadyState = 'green' | 'amber' | 'red' | 'wait';

/** The next move a red row offers on the page. */
export type ReadyAction = 'tv-link' | 'test-sound' | 'library';

export interface ReadyRow {
	id: ReadyRowId;
	label: string;
	state: ReadyState;
	status: string;
	/** Only on red or amber: the one thing to do. */
	fix?: string;
	/** When the fix is advice rather than a step: an amber badge, with `fix` behind it (#1468). */
	badge?: string;
	/** The technical line behind "Details", on red rows only. */
	detail?: string;
	action?: ReadyAction;
}

export const READY_LABELS: Record<ReadyRowId, string> = {
	tv: 'TV',
	sound: 'TV sound',
	maker: 'Karaoke maker',
	youtube: 'YouTube',
	lyrics: 'Lyrics',
	room: 'Room for songs'
};

/** A check that has not answered by then reads red, never green. */
export const READY_TIMEOUT_MS = 2_000;
/** The recheck's rate limit. */
export const RECHECK_EVERY_MS = 5_000;
/** Above this many minutes a song, the maker row is amber: it works, but slowly. */
export const SLOW_MINUTES = 5;
/** Below this many songs of room, the room row is red. */
export const ALMOST_FULL_SONGS = 10;

export interface ReadyWorker {
	capabilities: string[];
	device?: string;
	notes: { code: string; text: string; detail?: string }[];
	/** When its lyrics check last answered; undefined while the first one runs. */
	lyricsAt?: number;
}

/** Every fact the six rows read, gathered by the route. Nothing here names a host, a path or a secret. */
export interface ReadyFacts {
	now: number;
	/** The room's TV's name, when it is open and holds the seat. */
	tvName: string | null;
	audio: 'ok' | 'locked' | null;
	workers: ReadyWorker[];
	/** Whether the fleet can make a song at the room's quality (`WorkerHub.canMake`). */
	canMake: boolean;
	/** The typical pick-to-ready on this box, in minutes, when enough songs were made to say. */
	typicalMinutes: number | null;
	/** When the host last tapped Check again. */
	recheckAt: number | null;
	/** Songs that fit in what is free; null when the room could not be measured in time. */
	roomForSongs: number | null;
}

const row = (id: ReadyRowId, state: ReadyState, status: string, more: Partial<ReadyRow> = {}): ReadyRow => ({
	id,
	label: READY_LABELS[id],
	state,
	status,
	...more
});

const NO_MAKER = { fix: 'Start the karaoke maker.' };

/** The six rows. `machine` adds the machine facts (the device, each red row's technical detail), which only the host
 *  reads, as `/api/metrics` keeps worker details from a guest. */
export function readyRows(f: ReadyFacts, { machine }: { machine: boolean }): ReadyRow[] {
	const notes = f.workers.flatMap((w) => w.notes);
	const note = (code: string) => notes.find((n) => n.code === code);
	const noWorker = f.workers.length === 0;

	// A green row's status is a short label beside a check (#1468); a red one still says what is wrong.
	const tv = f.tvName
		? row('tv', 'green', f.tvName)
		: row('tv', 'red', 'No TV is open', { fix: 'Open the TV link on the big screen.', action: 'tv-link' });

	const sound = !f.tvName
		? row('sound', 'red', 'No TV to play on', { fix: 'Open the TV first.', action: 'tv-link' })
		: f.audio === 'ok'
			? // Only what was checked: the TV's browser started audio. A muted TV or a switched-off speaker still passes.
				row('sound', 'green', 'Plays')
			: f.audio === 'locked'
				? row('sound', 'red', 'The TV needs one tap before it can play sound', {
						fix: 'Tap the TV screen once.',
						action: 'test-sound'
					})
				: row('sound', 'wait', 'Not checked yet', { fix: 'Play a test sound on the TV.', action: 'test-sound' });

	// A worker that reports no device may well have a GPU, so it is never shown as cpu; with none, the part goes (#1650).
	const device = machine ? f.workers.find((w) => w.device)?.device : undefined;
	const pace = f.typicalMinutes === null ? null : `~${Math.max(1, Math.round(f.typicalMinutes))} min a song`;
	const ready = ['Ready', device, pace].filter(Boolean).join(' · ');
	const empty = note('no-capabilities');
	const maker = noWorker
		? row('maker', 'red', 'Not connected', NO_MAKER)
		: !f.canMake
			? row('maker', 'red', "Connected, but it can't make karaoke", {
					fix: 'Check the karaoke maker’s setup.',
					...(empty ? { detail: empty.text } : {})
				})
			: f.typicalMinutes !== null && f.typicalMinutes > SLOW_MINUTES
				? row('maker', 'amber', ready, { badge: 'Slow', fix: 'Songs take a while: pick early.' })
				: row('maker', 'green', ready);

	const gap = note('youtube-gap');
	const youtube = noWorker
		? row('youtube', 'red', 'Needs the karaoke maker', NO_MAKER)
		: gap
			? row('youtube', 'red', 'YouTube downloads will fail', {
					fix: `The karaoke maker is missing ${gap.text.replace(/^YouTube downloads will fail without /, '')}.`,
					detail: gap.text
				})
			: f.workers.some((w) => w.capabilities.includes('fetch:ytdlp'))
				? row('youtube', 'green', 'Works')
				: row('youtube', 'red', "The karaoke maker can't download", {
						fix: 'Install yt-dlp where the karaoke maker runs.'
					});

	const lost = note('lyrics-unreachable');
	// Green only once a check answered AFTER the host's last tap: an older answer is not this check's.
	const answered = f.workers.filter(
		(w) => w.lyricsAt !== undefined && (f.recheckAt === null || w.lyricsAt >= f.recheckAt)
	);
	const lyrics = noWorker
		? row('lyrics', 'red', 'Needs the karaoke maker', NO_MAKER)
		: lost
			? row('lyrics', 'red', "Can't reach the lyrics service", {
					badge: 'Heard words',
					fix: "Songs will use heard words, which are less accurate and slower. Check this box's internet.",
					detail: lost.detail
				})
			: answered.length > 0
				? row('lyrics', 'green', 'Works')
				: f.recheckAt !== null && f.now - f.recheckAt > READY_TIMEOUT_MS
					? row('lyrics', 'red', "Didn't answer", {
							fix: 'Tap Check again. If it stays red, restart the karaoke maker.'
						})
					: row('lyrics', 'wait', 'Checking…');

	const room =
		f.roomForSongs === null
			? row('room', 'red', "Didn't answer", { fix: 'Tap Check again.' })
			: f.roomForSongs < ALMOST_FULL_SONGS
				? row('room', 'red', `Almost full: room for ${f.roomForSongs} more`, {
						fix: 'Clear space in Library.',
						action: 'library'
					})
				: row('room', 'green', roomLabel(f.roomForSongs));

	const rows = [tv, sound, maker, youtube, lyrics, room];
	return machine ? rows : rows.map((r) => ({ ...r, detail: undefined }));
}

/** "About" carries two significant digits at most, and past a thousand the count stops mattering (#1650). */
export function roomLabel(songs: number): string {
	if (songs >= 1000) return '1,000+ songs';
	return `~${new Intl.NumberFormat('en', { maximumSignificantDigits: 2 }).format(songs)} songs`;
}
