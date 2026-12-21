// The worker screens' words: A-07 Workers, A-08 a worker and its job cards, A-09 Model profile and A-10 Test this
// worker. en-admin.ts puts them under `t.admin`; admin code imports `t` from there (AR-37a).

// A-07 §8: the page, then the parts WorkerRow renders. The empty note's {code} parts are split out.
export const workers = {
	title: 'Workers',
	summary: (n: number, gpu: number, offline: number, made: number, waiting: number) =>
		`${n === 1 ? '1 worker' : `${n} workers`} · ${gpu} GPU · ${offline} offline · ${made} being made${waiting ? `, ${waiting} waiting` : ''}`,
	empty: {
		title: 'No workers connected',
		line: 'Start one:',
		// #5279: the Quickstart's own command, which runs from the repo root (compose's file is in docker/).
		cmd: './dev.sh compose --stems up -d',
		note: (url: string, tail: string) => [
			'On another computer, also set ',
			`ENCORE_CORE_URL=${url}`,
			' and ',
			'ENCORE_WORKER_TOKEN',
			' (',
			`---- ${tail}`,
			').'
		],
		/** With no worker token set up, a worker needs only the address. */
		noteNoToken: (url: string) => ['On another computer, also set ', `ENCORE_CORE_URL=${url}`, '.']
	},
	status: {
		working: 'Working',
		idle: 'Idle',
		offline: (ago: string) => `Offline · last seen ${ago}`,
		missing: 'Model missing',
		problem: (p: string) => `Has a problem: ${p}`
	},
	now: (what: string, title: string, pct: number | null) => `Now: ${what} ${title}${pct ? ` · ${pct}%` : ''}`,
	// `now` in the parts WorkerRow draws, so the title can be set in italics.
	nowLead: (what: string) => `Now: ${what} `,
	nowPct: (pct: number | null) => (pct ? ` · ${pct}%` : ''),
	job: { fetch: 'Download', stems: 'Stems', align: 'Lyrics' },
	/** What a working worker's "Now:" line says it's doing (`admin.js` `w.now.what`). */
	doing: { fetch: 'Downloading', stems: 'Splitting the voice', align: 'Timing the lyrics' },
	jobOff: (job: string) => `${job} off`,
	jobWhenBack: (job: string) => `${job} · when it's back`,
	badge: { changed: (n: number) => `${n} changed from default`, outdated: 'Needs an update' }
} as const;

// A-10 §8: Test this worker (a sheet over A-08).
export const test = {
	title: (w: string) => `Test ${w}`,
	body: 'A 20-second sample; nothing is saved.',
	step: { fetch: 'Download the sample', stems: 'Split the voice', align: 'Time the lyrics' },
	waiting: 'Waiting',
	running: 'Running…',
	runningFor: (t: string) => `Running… ${t}`,
	pass: (t: string) => `Pass · ${t}`,
	fail: 'Fail',
	start: 'Start the test',
	testing: 'Testing…',
	done: 'Done',
	again: 'Test again',
	changeModel: 'Change the model',
	passed: 'Passed',
	failedAt: (step: string) => `Failed at ${step}`,
	nothingOn: 'Every job is off. Turn one on to test it.',
	cantStart: {
		offline: (w: string) => `Couldn't start the test: ${w} is offline.`,
		busy: (w: string) => `A test is already running on ${w}.`,
		making: (w: string) => `${w} is making a song for the room. Try again when it's done.`,
		failed: "Couldn't start the test."
	},
	droppedOff: (w: string) => `${w} went offline during the test.`
} as const;

// A-09 §8: the model profile every worker inherits.
export const profile = {
	title: 'Model profile',
	sub: 'Defaults for every worker',
	noWorkers: 'No workers yet',
	// R5-105: shown only when the workers differ, "2 of 3 · 1 set their own"; the tail is for screen readers. A
	// worker's own value can equal this one (#3703), so not "changed".
	uses: (k: number, n: number) => `${k} of ${n}`,
	usesTail: ' workers use this',
	changed: (c: number) => ` · ${c} set their own`,
	upgrade: {
		label: 'Make a better copy later',
		help: (m: string) => `With ${m}`
	},
	rooms: {
		title: 'Rooms',
		label: 'Highest quality a room can pick',
		none: 'No limit',
		ft: 'Up to Demucs fine-tuned',
		fast: 'Up to Demucs (fastest)'
	},
	route: {
		title: 'Which worker gets a job',
		gpu: 'Send stem splitting to GPU workers first',
		cpu: 'Use a CPU worker after',
		sooner: 'Sooner',
		later: 'Later',
		min: (n: number) => `${n} min`
	},
	banner: { title: 'Songs already made keep their model', link: 'Re-make old songs in bulk' },
	noneHave: 'No online worker has this model',
	toast: { model: 'Saved · new jobs use it' }
} as const;

// A-08 §8: one worker's page.
export const worker = {
	back: 'Workers',
	test: 'Test this worker',
	rename: 'Rename',
	resetAll: (n: number) => `Reset ${n} to default`,
	forget: 'Forget this worker',
	// 00-shell §7: a region whose fetch failed says so in its own place.
	loadFailed: "Couldn't load this",
	retry: 'Try again',
	offline: (time: string, ago: string) => `Offline since ${time} (${ago})`,
	// #4134: it still runs jobs; core never turns an older worker away.
	outdated: 'Older than core. Update it.',
	notFoundTitle: 'Worker',
	notFound: 'Not connected or saved',
	backToWorkers: 'Back to Workers',
	machine: {
		title: 'Machine',
		device: 'Device',
		gpuMem: 'GPU memory',
		cpu: 'CPU',
		mem: 'Memory',
		version: 'Worker version',
		runsIn: 'Runs in',
		docker: 'Docker',
		podman: 'Podman',
		direct: 'Directly',
		none: 'none',
		gpu: (name: string) => `GPU · ${name}`,
		cpuOnly: 'CPU only',
		cores: (n: number) => `${n} cores`,
		// GiB: saved-workers.ts converts by 1024³, the unit the worker's boot log uses.
		gb: (n: number) => `${n} GiB`
	},
	jobs: {
		title: 'Last 10 jobs',
		none: 'No jobs yet.',
		// R5-104: today's rows sit under one header, with the clock in place of the day.
		today: 'Today',
		// admin.js:691: the job's name, its model, its Whisper reader, when it was queued.
		line: (job: string, model: string | null, asr: string | null, when: string) =>
			[job, model, asr && `Whisper ${asr}`, when].filter(Boolean).join(' · ')
	},
	result: { ready: 'Ready', failed: 'Failed', retried: 'Retried' },
	toast: {
		takes: (w: string, job: string) => `${w} takes ${job} jobs`,
		noLonger: (w: string, job: string) => `${w} no longer takes ${job} jobs`,
		finishesFirst: ' · its current song finishes first',
		resetAll: (w: string) => `${w} uses the default profile again`,
		renamed: (n: string) => `Renamed to ${n}`,
		forgotten: (w: string) => `${w} forgotten`,
		failed: "Couldn't save · Try again",
		saved: (w: string, m: string) => `Saved · ${w} can load ${m}`,
		savedPlain: 'Saved',
		reset: (v: string) => `Back to the default: ${v}`,
		atOnce: 'Saved · applies between songs',
		// §5: the worker's own error line is the card's ErrorLine, under it (#4868).
		loadFailed: (w: string, m: string) => `${w} couldn't load ${m}`,
		wentOffline: (w: string) => `${w} went offline`,
		notHere: (m: string) => `${m} isn't on this worker`
	},
	lastOff: {
		title: 'No worker will be able to make new songs',
		body: (w: string, does: string) => `${w} is the last online worker that ${does}.`,
		yes: 'Turn it off'
	},
	forgetConfirm: {
		title: (w: string) => `Forget ${w}?`,
		body: 'Its settings are deleted; if it reconnects, it starts on the default profile.',
		yes: 'Forget it'
	},
	renameSheet: {
		title: (w: string) => `Rename ${w}`,
		label: 'Name',
		help: (id: string) => ['The id ', id, ' stays.'],
		save: 'Save'
	}
} as const;

// A-08 §8: the job cards (A-09 shares them).
export const jobs = {
	// A-23 §8 `admin.jobs.name`: each job type's name in the metrics and the song log.
	name: {
		fetch: 'Download',
		stems: 'Split the voice',
		align: 'Time the lyrics',
		'stems-upgrade': 'Better stems',
		'stems-remake': 'Re-make sound',
		'align-remake': 'Re-make lyrics',
		shift: 'Make a key'
	},
	card: { fetch: 'Download', stems: 'Split the voice (stems)', align: 'Time the lyrics' },
	// R5-100: a worker's job switch in its card's header, named by these.
	let: {
		fetch: 'Let this worker download songs',
		stems: 'Let this worker split stems',
		align: 'Let this worker time lyrics'
	},
	noun: { fetch: 'download', stems: 'stems', align: 'lyrics' },
	source: {
		label: 'Audio source',
		// A-08's and A-09's helper, a link to A-15 (admin.js `jobCards`).
		link: 'Change on Sources',
		value: 'YouTube (yt-dlp)'
	},
	atOnce: { fetch: 'Downloads at once', stems: 'Songs split at once' },
	quality: {
		label: 'Quality vs speed',
		faster: 'Faster',
		balanced: 'Balanced',
		better: 'Better',
		custom: 'Custom',
		output: (step: string, model: string) => `${step} · ${model}`
	},
	stemModel: { label: 'Stem model' },
	device: {
		label: 'Device',
		// §4 "Set by `ENCORE_DEVICE`": the page draws the env name in mono after this.
		help: 'Set by',
		picked: 'Picked by the worker',
		gpu: (name: string) => `GPU (${name})`,
		cpu: (n: number) => `CPU, ${n} cores`
	},
	sync: { label: 'Lyric timing', word: 'Word by word', line: 'Line by line' },
	aligner: { label: 'Timer (aligner) model' },
	asr: { label: 'Lyrics reader (Whisper)' },
	// R5-103: the normal case has no label; only the worker's own setting says so (A-08 §8). A pick equal to
	// the main settings' is still kept as this worker's own (#3703), so Reset still has something to undo.
	line: { changed: 'Changed from default', reset: 'Reset' },
	notOnWorker: 'Not on this worker',
	missing: 'Not on this worker. Pick one it has.',
	slowCpu: 'Slow on CPU',
	asrQuality: 'Lyrics reader quality',
	resetDefault: 'Reset to the default',
	memWarn: (need: number, have: number) => `Needs about ${need} GiB; this GPU has ${have} GiB`,
	memWarnBody: 'It may run out of memory and fail its songs.',
	useAnyway: 'Use it anyway'
} as const;
