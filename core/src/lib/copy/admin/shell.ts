// The admin shell's words (screens/admin/00-shell.md): the banner, the two shells, the pulse, the box drawer, the More
// hub and the shared parts. en-admin.ts puts them under `t.admin`; admin code imports `t` from there (AR-37a).
import { plural } from '../format';

type BlockedJob = 'fetch' | 'stems' | 'align';
/** A-07's banner and the drawer: "No worker online can download, split or time songs." (#5202). */
function noneCan(jobs: readonly BlockedJob[]): string {
	const verb = { fetch: 'download', stems: 'split', align: 'time' };
	const words = jobs.map((j) => verb[j]);
	const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words.at(-1)}` : (words[0] ?? '');
	return `No worker online can ${list} songs`;
}

// screens/admin/00-shell.md ADM-SH-21, ADM-SH-22
export const conn = {
	title: 'Reconnecting…',
	line: "Can't reach the box",
	back: 'Connected again',
	disabled: 'Reconnecting…'
} as const;

// With no clipboard (plain http) the text is selected for a copy by hand, and the label still says `done`.
export const copy = { label: 'Copy', done: 'Copied' } as const;

// screens/admin/00-shell.md §2 and §5: the two shells, the pill, the box drawer and the More hub (ENC-ADMA-003).
export const shell = {
	brand: 'Encore',
	serverAdmin: 'Server admin',
	admin: 'Admin',
	signedInUntil: (date: string) => `Signed in until ${date}`,
	backToParty: 'Back to the party',
	party: 'Party',
	navLabel: 'Admin areas',
	tabsLabel: 'Admin',
	docTitle: (screen: string) => `${screen} · Server admin · Encore`,
	groups: { box: 'Box', songs: 'Songs', server: 'Server', people: 'People', access: 'Access', later: 'Later' },
	rows: {
		home: 'Admin home',
		workers: 'Workers',
		profile: 'Model profile',
		library: 'Library',
		metrics: 'Processing metrics',
		bannedSongs: 'Banned songs',
		storage: 'Storage',
		network: 'Network and joining',
		sources: 'Sources',
		rules: 'Song-making rules',
		tvExtras: 'TV extras',
		accounts: 'Accounts',
		access: 'Admin access',
		rooms: 'Rooms',
		about: 'About',
		tags: 'Tag songs'
	},
	tabs: { status: 'Status', box: 'Box', songs: 'Songs', more: 'More' },
	badge: {
		cantMake: "Can't make songs",
		toCheck: (n: number) => `${n} to check`,
		reports: (n: number) => `${n} ${n === 1 ? 'report' : 'reports'}`,
		low: 'Low',
		http: 'http',
		turnedOff: 'Turned off'
	},
	dot: {
		cantMake: ", new songs can't be made",
		toCheck: (n: number) => `, ${n} to check`,
		reports: ', lyrics reports',
		needsYou: ', needs you'
	}
} as const;

// §5.2
export const pulse = {
	noWorker: 'No worker connected',
	noWorkerAnd: (n: number) => `No worker connected · ${n} more to check`,
	blocked: "New songs can't be made",
	making: (n: number) => (n === 1 ? '1 song being made' : `${n} songs being made`),
	nothing: 'Nothing being made',
	offline: (n: number) => (n === 1 ? ' · 1 worker offline' : ` · ${n} workers offline`),
	missing: (n: number) => ` · ${plural(n, 'model', 'models')} missing`,
	storageLow: ' · storage low',
	line2: (waiting: number, failed: number) => `${waiting} waiting · ${failed} failed today`,
	workersUp: (up: number, all: number) => ` · ${up} of ${plural(all, 'worker', 'workers')} up`,
	cantMake: "Can't make songs · ",
	toCheck: (n: number) => `${n} to check`,
	allGood: 'All good',
	label: (line1: string, line2: string) => `The box right now: ${line1}. ${line2}. Open details`
} as const;

// §5.4: one job's line in A-06, the drawer, A-23 and A-24.
export const queue = {
	// No percent before the worker sends one: a stage with no progress read "0%" as if stuck (#5202).
	finishing: (worker: string, pct: number) => `${worker}${pct ? ` · ${pct}%` : ''} · finishes, then stops`,
	running: (worker: string, pct: number) => (pct ? `${worker} · ${pct}%` : worker),
	started: (worker: string, ago: string) => `${worker} · started ${ago}`,
	// Beside the "On hold" chip, so the line doesn't say it again (00-shell §5.4).
	onHold: (job: string) => `No worker ${job}`,
	jobs: { fetch: 'downloads songs', stems: 'splits the voice', align: 'times the lyrics' },
	noneCan,
	chip: { finishing: 'Finishing', running: 'Running', onHold: 'On hold', waiting: 'Waiting' },
	forName: (name: string) => `For ${name}`,
	nobody: 'Picked by nobody yet'
} as const;

// §5.3
export const drawer = {
	title: 'The box right now',
	workers: (up: number, all: number) => `Workers · ${up} of ${all} up`,
	// §5.3.2: the banner is this title alone (#4868).
	blocked: (jobs: readonly BlockedJob[]) => noneCan(jobs),
	making: (r: number, w: number) => `Being made · ${r} running, ${w} waiting`,
	nothingMade: 'Nothing is being made',
	failed: (n: number) => `Failed today · ${n}`,
	allFailures: 'All failures',
	nothingFailed: 'Nothing failed today',
	key: 'Admin key',
	access: 'Admin access',
	device: { gpu: 'GPU', cpu: 'CPU' },
	pct: (n: number) => `${n}%`,
	status: { offline: 'Offline', problem: 'Model missing' }
} as const;

// §5.5
export const more = {
	title: 'Settings',
	groups: { making: 'Making songs', box: 'The box', people: 'People', access: 'Access', later: 'Later' },
	// The only helper lines (lean: a row carries one only when it is data).
	storage: (gb: string) => `${gb} GB left`,
	about: 'About this box',
	rooms: (host: string) => `${host} is host`,
	noHost: 'No host',
	key: "Where's my admin key?"
} as const;

export const role = { host: 'host', admin: 'admin' } as const;

// ADM-SH-13 (AR-29): the toast when a stashed draft comes back after sign-in.
// S-03 and S-02's titles, inside the admin pane (00-shell §7).
export const common = {
	draftRestored: 'Your unsaved changes are back',
	// ADM-SH-23: any Undo the server refused or never got.
	undoFailed: "Couldn't undo · Try again",
	notFound: "That doesn't exist",
	error: 'Something broke',
	// S-02, for the pages that wait on the channel when its first snapshot never comes.
	loadFailed: "Couldn't load this",
	retry: 'Try again',
	// A-23 §8 `admin.common.dur.*` (admin.js:37-44): a duration as the admin reads it.
	dur: {
		s: (s: number) => `${s} s`,
		m: (m: number) => `${m} min`,
		ms: (m: number, s: number) => `${m} min ${s} s`,
		hm: (h: number, m: number) => `${h} h ${m} min`,
		none: '–'
	},
	// admin.js:55 `when`: a time today, else its day.
	when: {
		today: (clock: string) => `Today ${clock}`,
		day: (day: string, clock: string) => `${day}, ${clock}`
	},
	// admin.js:45-51
	ago: {
		now: 'just now',
		min: (n: number) => `${n} min ago`,
		hours: (h: number, m: number) => (m ? `${h} h ${m} min ago` : `${h} h ago`),
		days: (d: number) => (d === 1 ? '1 day ago' : `${d} days ago`)
	}
} as const;

// 00-shell §6: the shared admin parts (src/lib/admin/parts/).
export const parts = {
	needsYou: { ok: 'Ready', warn: 'Check', no: 'Not ready', info: 'New', off: 'Off' },
	errorLine: { more: 'Show the whole error', less: 'Show less' },
	device: { gpu: 'GPU', cpu: 'CPU' },
	// A-11 §3: the phone's Songs tab switcher.
	songsSwitch: { label: 'Songs', library: 'Library', metrics: 'Processing' }
} as const;
