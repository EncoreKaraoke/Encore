// A-23 Processing metrics and A-24 Song making log. en-admin.ts puts them under `t.admin`; admin code imports `t`
// from there (AR-37a).
import { plural } from '../format';

// A-23 §8 Processing metrics (#2099); `legend`, `part`, `trend` and `spark.open` are the metrics parts' too.
export const metrics = {
	title: 'Processing metrics',
	about: 'From the job log, one row per attempt.',
	aboutSummary: 'About these numbers',
	filter: {
		title: 'Filter',
		range: 'Date range',
		today: 'Today',
		d7: '7 days',
		d30: '30 days',
		worker: 'Worker',
		allWorkers: 'All workers',
		gpu: '(GPU)',
		cpu: '(CPU)',
		model: 'Model',
		allModels: 'All models',
		type: 'Job type',
		allJobs: 'All jobs',
		export: 'Export',
		csv: 'Download CSV',
		attempts: (n: number) => `${n} attempts`,
		more: (k: number) => (k ? `More filters (${k} on) and CSV` : 'More filters and CSV')
	},
	ov: {
		title: 'Overview',
		today: 'Songs made today',
		week: 'This week',
		inFilter: 'In this filter',
		median: 'Median time to ready',
		p90: (d: string) => `9 in 10 songs ready within ${d}`,
		ok: 'Succeeded',
		okOf: (a: number, b: number) => `${a} of ${b} songs`,
		failed: 'Failed',
		failedLine: (g: number, f: number) =>
			`${plural(g, 'song', 'songs')} not ready, ${plural(f, 'attempt', 'attempts')} failed or retried`,
		tooFew: 'Under 10 songs: averages are rough',
		pct: (p: number) => `${p}%`
	},
	time: {
		title: 'Where the time goes',
		typical: 'Typical song',
		inside: 'Inside each step',
		step: 'Step',
		part: 'Part',
		runs: 'Runs',
		avg: 'Average'
	},
	who: {
		title: 'By worker and by model',
		gpuBanner: (x: string) => `GPU splits stems ${x}× faster than CPU`,
		gpuLine: (g: string, c: string) => `GPU ${g}× song length · CPU ${c}×`,
		perWorker: 'Per worker',
		worker: 'Worker',
		device: 'Device',
		jobs: 'Jobs',
		download: 'Download',
		stems: 'Stems',
		lyrics: 'Lyrics',
		speed: 'Stems speed',
		failures: 'Failures',
		none: 'None',
		failedN: (n: number) => `${n} failed`,
		stemModels: 'Stem models',
		readers: 'Lyrics readers',
		model: 'Model',
		runs: 'Runs',
		avg: 'Average',
		modelSpeed: 'Speed',
		on: 'On',
		xSong: (x: string) => `${x}× song`,
		whisper: (size: string) => `Whisper ${size}`,
		notRecorded: 'Not recorded'
	},
	queue: {
		title: 'Queue right now',
		none: 'Nothing being made',
		started: (d: string) => `started ${d} ago`,
		waiting: (d: string) => `waiting ${d}`
	},
	fails: {
		title: 'Failures',
		none: 'No failures',
		/** After the song's title: " · Split the voice · try 2". */
		step: (job: string, n: number) => ` · ${job} · try ${n}`,
		showAll: (n: number) => `Show all ${n}`,
		more: 'Show more',
		remake: 'Re-make',
		// While the request is on its way: Queued only once the box said yes.
		queuing: 'Queuing…',
		queued: 'Queued',
		toast: (title: string) => `Re-make of ${title} queued`,
		failed: "Couldn't re-make it · Try again",
		neverMade: (title: string) =>
			`${title} was never made, so there is nothing to re-make · Pick it on a phone to make it`,
		retried: 'Retried',
		failedChip: 'Failed'
	},
	legend: { wait: 'Waiting or failed tries (striped)', fetch: 'Download', stems: 'Stems', lyrics: 'Lyrics' },
	part: { wait: 'Waiting', fetch: 'Download', stems: 'Stems', lyrics: 'Lyrics' },
	trend: {
		title: 'Songs made per day',
		heading: 'Trends',
		made: 'Made',
		notMade: 'Not made (striped)',
		day: (d: string, a: number, b: number) => `${d}: ${a} made, ${b} not`
	},
	spark: {
		title: (n: number) => `Charts · last ${n} days`,
		trend: 'Songs made per day',
		trendNow: (today: number, n: number) => `${today} today · ${n} in this filter`,
		time: 'Time to ready',
		timeNow: (d: string) => `Median ${d}`,
		fails: 'Failed or retried',
		failsNow: (today: number, n: number) => `${today} today · ${n} in this filter`,
		who: 'By worker and model',
		whoNow: (x: string) => `GPU splits stems ${x}× faster than CPU`,
		whoNone: 'Jobs, speed and failures per worker',
		perDay: (v: string) => `Per day: ${v}`,
		medianDay: (v: string) => `Daily median in seconds: ${v}`,
		noneDay: 'none',
		perWorker: 'Jobs per worker',
		open: 'Open the chart'
	},
	noMatch: 'No jobs match these filters',
	noData: 'No songs made yet. Numbers show up after the first song is ready.',
	csvToast: (f: string, n: number) => `Downloaded ${f} · ${n} attempts`,
	csvFailed: "Couldn't download the CSV · Try again",
	loadFailed: "Couldn't load this",
	retry: 'Try again'
} as const;

// A-24 §8 Song making log (#2100); its failure sentence is A-06's (`home.needs.failed`, decision 3).
export const log = {
	back: 'Processing metrics',
	// The h1 until the song lands, so focus never meets an empty heading.
	loading: 'Song making log',
	sub: (artist: string, len: string, n: number) =>
		[artist, `${len} long`, n === 1 ? 'sung once' : `sung ${n} times`].filter(Boolean).join(' · '),
	fix: 'Fix this song',
	cant: { title: "Couldn't be made" },
	now: (job: string, line: string) => (line ? `Now: ${job} · ${line}` : `Now: ${job}`),
	nowLine: (who: string, stage: string | null) => (stage ? `${who} · step ${stage}` : who),
	run: {
		title: (n: number, when: string) => `Run ${n} · ${when}`,
		ready: (d: string) => `Ready in ${d}`,
		making: 'Being made',
		notReady: 'Not ready'
	},
	result: { ready: 'Ready', retried: 'Retried', failed: 'Failed' },
	col: {
		step: 'Step',
		worker: 'Worker',
		model: 'Model',
		waited: 'Waited',
		took: 'Took',
		result: 'Result',
		error: 'Error'
	},
	try: (n: number) => ` · try ${n}`,
	workerCell: (w: string, dev: string, threads: number | null) =>
		threads ? `${w} · ${dev}, ${threads} threads` : `${w} · ${dev}`,
	// The worker cell's second line: the boot settings this step used, grouped per engine; a value set by hand
	// says so where it stands, and an unmarked one was picked.
	set: {
		atOnce: (n: number) => `${n} at once`,
		noWarmup: 'no warm-up',
		demucs: (parts: string) => `demucs ${parts}`,
		jobs: (n: number) => `${n} ${n === 1 ? 'job' : 'jobs'}`,
		keptLoaded: 'kept loaded',
		perSong: 'loaded per song',
		vad: (threads: string) => `voice detection ${threads}`,
		whisper: (parts: string) => `whisper ${parts}`,
		threads: (n: number) => `${n} ${n === 1 ? 'thread' : 'threads'}`,
		batch: (n: number) => `batch ${n}`,
		byHand: (s: string) => `${s} by hand`,
		// The first line's own settings, when one was set by hand.
		names: { device: 'device', backend: 'backend', threads: 'threads' }
	},
	align: (size: string, mode: string, aligner: string) => `Whisper ${size}, ${mode}, ${aligner}`,
	forced: 'word by word',
	lines: 'line by line',
	download: 'YouTube (yt-dlp)',
	// admin-data.js `models.aligner`, without "(default)" (R4B-20); an id not here reads as itself.
	aligners: {
		HUBERT_ASR_LARGE: 'HuBERT large',
		HUBERT_ASR_XLARGE: 'HuBERT extra large',
		WAV2VEC2_ASR_LARGE_960H: 'wav2vec 2 large',
		MMS_FA: 'MMS (many languages)'
	} as Record<string, string>,
	inside: 'Inside each step',
	noLog: 'Made before the job log',
	gone: 'Not in the library',
	backTo: 'Back to Processing metrics',
	older: (n: number) => `Show older runs (${n})`
} as const;
