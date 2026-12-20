// A-06 Admin home's words. en-admin.ts puts them under `t.admin`; admin code imports `t` from there (AR-37a).

// A-06 §8 Admin home. The summary is A-07's (`workers.summary`), the same sentence.
export const home = {
	title: 'Admin home',
	glance: {
		title: 'At a glance',
		workers: 'Workers',
		online: (up: number, all: number) => `${up} of ${all} online`,
		cantMake: " · can't make songs",
		modelMissing: ' · 1 model missing',
		making: 'Being made',
		running: (r: number, w: number) => `${r} running · ${w} waiting`,
		onHold: (r: number, w: number) => `${r} running · ${w} on hold`,
		failed: 'Failed today',
		failedN: (n: number) => (n === 1 ? '1 attempt failed or retried' : `${n} attempts failed or retried`),
		none: 'Nothing failed',
		key: 'Admin key and link'
	},
	needs: {
		title: 'Needs you',
		noWorker: {
			title: 'No worker connected',
			fix: 'How to start a worker'
		},
		blocked: {
			title: (job: string) => `No worker ${job}`,
			line: "New songs can't be made",
			fix: 'Open Workers'
		},
		offline: {
			title: (w: string) => `${w} is offline`,
			line: (ago: string) => `Last seen ${ago}`,
			fix: (w: string) => `Open ${w}`
		},
		offlineMany: {
			title: (n: number) => `${n} workers are offline`,
			line: (names: string, k: number) => (k ? `${names} and ${k} more` : names),
			fix: 'Open Workers'
		},
		missing: {
			title: (w: string) => `${w} can't run its stem model`,
			line: (m: string) => `${m} isn't on this worker`,
			fix: 'Pick a model'
		},
		storage: {
			title: 'Storage is nearly full',
			line: (free: string, stop: number) => `${free} GB left · new songs stop at ${stop} GB`,
			fix: 'Clear space'
		},
		http: {
			title: 'Phones join over plain http',
			line: 'Copy link, screen awake and TV key change need https',
			fix: 'How to fix'
		},
		tvExtraOff: { fix: 'Open TV extras' },
		failed: {
			title: (song: string) => `${song} couldn't be made`,
			// The lean line (fail.ts `failLine`) on A-06, A-23 and A-24: "{Job} on {worker}: {reason}", then who waited.
			at: (job: string, w: string, reason: string) => `${job} on ${w}: ${reason}`,
			kept: (at: string, singer: string) => `${at} · ${singer} kept their spot`,
			swap: (song: string) => `, picked ${song}`,
			nobody: (at: string) => `${at} · nobody was waiting`,
			fix: 'Open its log',
			// admin.js:158; a hung try in the log's own words (R5-141).
			reason: {
				'out-of-memory': 'out of memory',
				hung: 'stopped: no progress for 10 min',
				'worker-lost': 'the worker dropped off',
				'rate-limited': 'YouTube said too many requests',
				removed: 'the video was removed',
				silent: 'no voice found'
			} as Record<string, string>
		},
		ask: {
			title: (name: string, check: string) => `${name} asked about ${check}`,
			fix: 'Open Workers',
			seen: 'Mark as seen'
		},
		reports: {
			title: (n: number) => `${n} lyrics problems reported`,
			fix: 'Open reports'
		},
		allGood: { title: 'Everything is ready' },
		someone: 'A guest'
	},
	hide: 'Hide on phones tonight',
	unhide: 'Show on phones again',
	hiddenTag: (name: string, role: string) => `Hidden on phones by ${name} (${role})`,
	hidden: {
		title: 'Hidden on phones',
		row: (name: string, role: string, time: string) => `By ${name} (${role}) at ${time}`,
		again: 'Show it again'
	},
	check: { make: 'Making new songs', space: 'Room for new songs', join: 'Phones joining' },
	toast: {
		hidden: 'Hidden on phones tonight',
		shown: 'Showing on phones again',
		seen: 'Marked as seen',
		failed: "Couldn't save · Try again"
	},
	making: {
		title: 'Making right now',
		all: 'All metrics',
		none: 'Nothing being made',
		// admin.js:531
		job: {
			fetch: 'Download',
			stems: 'Split the voice',
			align: 'Time the lyrics',
			'stems-upgrade': 'Better stems',
			'stems-remake': 'Re-make sound',
			'align-remake': 'Re-make lyrics',
			shift: 'Make a key'
		},
		line: (job: string, sub: string) => (sub ? `${job} · ${sub}` : job)
	},
	box: {
		title: 'The box',
		made: 'Songs made this week',
		typical: 'Typical time to ready',
		// Where the two numbers would be when /api/admin/metrics failed (§5 Error).
		both: 'Songs made this week, typical time to ready',
		room: 'Room for songs',
		left: (gb: string) => `${gb} GB left`,
		host: "Tonight's host",
		noHost: 'Nobody yet',
		noRoom: 'No room open',
		version: 'Version',
		loadError: "Couldn't load this",
		retry: 'Try again'
	},
	first: {
		title: 'First run',
		tag: (done: number) => `${done} of 3 done · 1 optional`,
		state: { todo: 'To do', optional: 'Optional', after: 'After step 1', done: 'Done' },
		s1: { title: '1. Connect a worker', fix: 'Open Workers' },
		s2: {
			title: '2. Check the models',
			line: 'Defaults: Demucs, word-by-word timing, Whisper base',
			fix: 'Open Model profile'
		},
		s3: { title: '3. Test the worker', line: 'A 20-second sample, not saved', fix: 'Test a worker' },
		s4: {
			title: '4. Check phones can reach the box',
			line: (origin: string | null) => (origin ? `Guests open ${origin}` : 'No join address yet'),
			fix: 'Check the join address'
		},
		testOff: 'Connect a worker first',
		note: 'TV, sound and a test song: Room settings › Ready for tonight, on any phone.'
	}
} as const;
