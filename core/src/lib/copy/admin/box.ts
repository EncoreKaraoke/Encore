// The box screens' words: A-13 Storage, A-14 Network and joining, A-15 Sources, A-16 Song-making rules, A-21 About
// this box and A-25 TV extras. en-admin.ts puts them under `t.admin`; admin code imports `t` from there (AR-37a).
import { plural } from '../format';

// A-21 About this box (a P2 stub): read only; each row names the env var that sets it.
export const about = {
	title: 'About this box',
	sub: "Change these in the server's environment, then restart.",
	version: 'Version',
	listens: 'Listens on',
	join: 'Join address fallback',
	data: 'Data folder',
	media: 'Song folder',
	adminKey: 'Fixed admin key',
	cap: 'Storage cap',
	notSet: 'Not set',
	keyNotSet: 'New each start',
	set: 'Set',
	gb: (n: number) => `${n} GB`
} as const;

// A-14 §8: Network and joining.
export const network = {
	title: 'Network and joining',
	reach: {
		ok: 'Phones can reach the box',
		okLine: (t: string) => `Checked at ${t}`,
		no: "Phones can't reach the box",
		noLine: (a: string) => `This browser couldn't open ${a}.`,
		split: "The box reached itself; this browser couldn't.",
		none: "Phones can't join yet",
		noneLine: 'No join address. Set ENCORE_PUBLIC_ORIGIN, e.g. http://192.168.1.20:3000, and restart.',
		// #5280: the fix when this browser's address can be offered.
		use: (a: string) => `Use ${a}`
	},
	check: 'Check again',
	checking: 'Checking…',
	https: {
		ok: 'Secure address (https)',
		http: 'Phones join over plain http',
		httpLine: 'Copy link, screen awake and TV key change need https',
		fix: 'Set an https address'
	},
	address: {
		title: 'Join address',
		proxy: 'Through your https proxy',
		lan: 'This machine on the Wi-Fi',
		env: 'From ENCORE_PUBLIC_ORIGIN',
		here: "This browser's address",
		saved: 'Saved · the TV shows the new QR',
		// #4926's nit: the kept proxy address can be forgotten once another address is picked.
		forget: {
			row: 'Forget the proxy address',
			title: (a: string) => `Forget ${a}?`,
			body: 'It leaves the Join address list.',
			yes: 'Forget',
			// #5026: the address block it was in can go under the confirm, so a toast says it worked.
			done: 'Proxy address forgotten'
		}
	},
	join: {
		title: 'How guests join'
	},
	newCode: {
		group: 'Room code',
		row: 'Make a new one',
		title: 'Make a new room code?',
		body: 'Phones already in stay in; the old code ends.',
		yes: 'New code',
		done: (c: string) => `New code ${c}`
	},
	hiddenBy: (name: string, role: string) => `Hidden on phones by ${name} (${role})`,
	failed: "Couldn't save · Try again",
	loadFailed: "Couldn't load this",
	retry: 'Try again'
} as const;

// A-13 §8: Storage.
export const storage = {
	title: 'Storage',
	sub: (free: string, songs: number, used: string, cap: number, disk: string) =>
		`${free} GB left (about ${songs} songs) · ${used} of ${cap} GB cap used · disk ${disk} GB free`,
	// With no cap, what's left is the disk's free space, so the line doesn't say it twice (#5202).
	subNoCap: (free: string, songs: number, used: string) => `${free} GB left (about ${songs} songs) · ${used} GB used`,
	diskFirst: 'the disk fills before the cap',
	low: { title: (stop: number) => `Storage is nearly full: new songs stop at ${stop} GB left` },
	hiddenBy: (name: string, role: string) => `Hidden on phones by ${name} (${role})`,
	using: 'What’s using space',
	meter: (pct: number) => `${pct}% of the cap used`,
	part: {
		audio: { label: 'Original audio', note: 'Never cleared' },
		derived: { label: 'Made files (stems, mixes)', note: 'Unsung for 90 days can go' },
		meta: { label: 'Lyrics and song facts' },
		thumbs: { label: 'Thumbnails', note: 'Cache, refills itself' }
	},
	// R5-110: one helper per row; the Back up chip stays (data loss).
	tag: { backup: 'Back up' },
	clear: {
		group: 'Clear space',
		row: (gb: string) => `Clear ${gb} GB of made files`,
		help: 'Thumbnails, and stems unsung for 90 days',
		confirmTitle: (gb: string) => `Clear ${gb} GB?`,
		confirmBody: (n: number) =>
			`Removes thumbnails and the made files of ${plural(n, 'song', 'songs')} unsung for 90 days; audio and lyrics stay.`,
		yes: 'Clear space',
		clearing: 'Clearing…',
		done: (gb: string) => `Cleared ${gb} GB`
	},
	cap: {
		label: 'Cap for songs',
		// §8 "Set by {code:ENCORE_MEDIA_MAX_GB}": the page draws the env name in mono after this.
		help: 'Set by',
		value: (gb: number) => `${gb} GB`,
		none: 'No cap'
	},
	nothing: 'Nothing to clear right now',
	partial: (gb: string) => `Cleared ${gb} GB · Some files were in use`,
	failed: 'Couldn’t clear space · Try again',
	loadFailed: "Couldn't load this",
	retry: 'Try again'
} as const;

// A-25 §8: TV extras. `{extra}` is always a key's `label`, never the raw key. The sub says once what an extra is
// and that the TV may turn one off (less text: §8's intro, the plate's title and the confirm's middle repeat it).
export const tvExtras = {
	title: 'TV extras',
	sub: 'Heavier TV effects, off by default',
	chip: { autoOff: 'Turned off automatically' },
	// The auto-off plate: the chip says what happened, the plate where and when.
	autoOffWhere: (screen: string, time: string) => `${screen} · ${time}`,
	// A-06's Needs you row (D-48), which has no chip beside it, so it says both.
	autoOff: (extra: string) => `TV turned off ${extra} to stay smooth`,
	autoOffSub: (screen: string, time: string) => `${screen} · ${time}. Turn it back on to try again.`,
	// An extra this build has no name for (an unlisted one), so the raw key never shows.
	someExtra: 'an effect',
	backOn: 'Turn it back on',
	noScreen: 'No screen connected',
	confirm: {
		title: (extra: string) => `Turn on ${extra}?`,
		body: 'If the TV stutters, it switches this off by itself.',
		wasOff: (time: string, screen: string) => `It was turned off at ${time} on ${screen}.`,
		yes: 'Turn it on'
	},
	toast: {
		on: (extra: string) => `${extra} is on · watch the TV for a song`,
		off: (extra: string, fallback: string) => `${extra} is off · the TV shows ${fallback}`
	},
	// A zero part is left out: "0 animations" says nothing. A no-break space keeps "6 MB" on one line.
	budget: (layers: number, animations: number, heap: number) => {
		const nbsp = String.fromCharCode(0xa0);
		const parts = [
			layers ? `${layers} more ${layers === 1 ? 'layer' : 'layers'}` : '',
			animations ? `${animations} ${animations === 1 ? 'animation' : 'animations'}` : '',
			heap ? `${heap}${nbsp}MB` : ''
		].filter(Boolean);
		const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
		return list ? `Costs up to ${list} while it's on.` : '';
	},
	key: {
		beatVisualizer: {
			label: 'Beat visualizer',
			what: 'The moving bars behind the lyrics.',
			fallback: 'one static bar, painted once'
		},
		glowFlicker: {
			label: 'Glow flicker',
			what: 'Neon that breathes on plates, chips and rings.',
			fallback: 'the same glow, held steady at full strength'
		},
		denseCheers: {
			label: 'Dense cheers',
			what: 'A fountain of cheers, up to six names at once.',
			fallback: 'one cheer at a time, the rest added as +N'
		},
		hypeMeter: {
			label: 'Hype meter',
			what: 'A meter beside the cheers, and a flare when the room goes wild.',
			fallback: 'the cheer lane alone'
		},
		phaseCrossfade: {
			label: 'Phase crossfade',
			what: "The night's background fades over 8 seconds when the phase turns.",
			fallback: 'the background cuts, with one short fade over it'
		}
	} as Record<string, { label: string; what: string; fallback: string }>
} as const;

// A-15 §8 (#2093): where songs and lyrics come from, as the workers report it.
export const sources = {
	title: 'Sources',
	audio: { title: 'Audio', yt: 'YouTube (yt-dlp)' },
	yt: {
		ok: 'YouTube downloads work',
		history: 'Check history',
		okLine: (workers: string) => `Checked at start by ${workers}`,
		refusal: (ago: string) => ` · last "Too Many Requests" ${ago}, retried`,
		fail: 'YouTube check failed',
		failLine: (w: string) => `${w} reported:`
	},
	lyrics: {
		ok: 'Lyrics providers reachable',
		okLine: 'Captions, LRCmux, LRCLIB · Whisper if none answer',
		down: "Lyrics providers didn't answer",
		downLine: 'Whisper fills in (slower)'
	},
	env: {
		title: 'Set on each worker',
		annotate: 'Name songs with MusicBrainz',
		offline: 'Offline mode',
		providers: 'Lyrics providers',
		defaults: 'Defaults',
		on: 'On',
		off: 'Off',
		differs: 'Differs',
		offlineWorker: '(offline)',
		unknown: '–'
	},
	// §11: up to 3 names, then "and {n} more".
	names: (shown: string[], more: number) =>
		more > 0
			? `${shown.join(', ')} and ${more} more`
			: shown.length > 1
				? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
				: (shown[0] ?? ''),
	checking: 'Checking…',
	noWorker: 'No worker has checked yet',
	loadFailed: "Couldn't load this",
	retry: 'Try again'
} as const;

// A-16 §8 (#2094): the limits that keep workers from being swamped and the party from overflowing.
export const rules = {
	title: 'Song-making rules',
	picking: {
		title: 'Picking songs',
		label: 'Processing at once',
		help: 'per person',
		// NG-071 (5): the minus stops at the room's Songs in queue.
		atLeast: (n: number) => `per person · at least ${n}, the room's Songs in queue`,
		heldOpen: "per person · the room's Songs in queue has no limit",
		noLimit: 'No limit'
	},
	rooms: {
		title: 'Rooms',
		label: 'Most phones in one party',
		now: (here: number, cap: number, code: string) => `${here} of ${cap} phones connected to ${code} now`,
		// "Set by {code:ENCORE_MAX_PHONES}": the page draws the env name in mono after this (DL-BLD-313).
		env: 'Set by',
		envNoLimit: "Set by the box's settings: no limit"
	},
	better: {
		title: 'Better copies',
		label: 'Re-process at higher quality',
		which: 'Which model for better copies'
	},
	bulk: {
		title: 'Old songs',
		row: (n: number, m: string) => `Re-make ${plural(n, 'song', 'songs')} made with ${m}`,
		rowMany: (n: number) => `Re-make ${plural(n, 'song', 'songs')} made with older models`,
		rowNone: 'Re-make old songs',
		confirmTitle: (n: number) => `Re-make ${plural(n, 'song', 'songs')}?`,
		confirmBody: "They're split again with today's profile, after the songs people pick.",
		// A-16 §4: with several old models, the confirm lists each with its count.
		model: (m: string, n: number) => `${m}: ${plural(n, 'song', 'songs')}`,
		yes: (n: number) => `Re-make ${plural(n, 'song', 'songs')}`,
		done: (n: number) => `${plural(n, 're-make', 're-makes')} queued`
	},
	bulkNone: "Every song uses today's profile",
	bulkHeld: 'No worker can take them now.',
	overCap: 'Full: new phones wait for a spot',
	toast: {
		cap: (n: number) => `Saved · rooms take up to ${n} people`,
		noCap: 'Saved · no limit on phones'
	},
	fewer: 'Fewer',
	more: 'More',
	failed: "Couldn't save · Try again",
	loadFailed: "Couldn't load this",
	retry: 'Try again'
} as const;
