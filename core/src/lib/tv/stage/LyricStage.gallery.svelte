<!-- C11 gallery section (DS-25): every C11 state, TV frame only (DL-BLD-08). -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C11', title: 'TV lyric stage', surfaces: ['tv'] };
</script>

<script lang="ts">
	import { onMount, type ComponentProps } from 'svelte';
	import { parseLyricsDoc, type LyricLine, type LyricsDoc } from '../lyrics';
	import { buildLines, createLyricsEngine, type LyricsEngine } from './lyricsEngine';
	import { page } from '$app/state';
	import { parseFrameParams } from '$lib/gallery/enc/registry';
	import { READING_DOC } from '$lib/gallery/enc/reading-doc';
	import { WRAP_DOC } from '$lib/gallery/enc/wrap-doc';
	import type { ReactionBurst, Slot } from '$lib/contract';
	import type { NowView, PersonView, SongView, TvNoticeView, TvTurnView } from '$lib/party/types';
	import LyricStage from './LyricStage.svelte';
	import { ON_SCREEN_DEFAULT } from '../on-screen';
	import type { BuiltLine } from './types';

	const person = (id: string, firstName: string, slot: Slot): PersonView => ({
		id,
		name: firstName,
		firstName,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-04T20:00:00Z',
		sungTonight: 1
	});
	const theo = person('p-theo', 'Theo', 2);
	const jo = person('p-jo', 'Jo', 3);
	const priya = person('p-priya', 'Priya', 5);
	const sam = person('p-sam', 'Sam', 8);

	const song = (id: string, title: string, artist: string, durationSec: number): SongView => ({
		id,
		title,
		artist,
		durationSec,
		state: 'ready',
		duet: false,
		signColour: 'pink',
		tags: []
	});
	const brightside = song('s-1', 'Mr Brightside', 'The Killers', 222);
	const queen = song('s-2', 'Dancing Queen', 'ABBA', 231);

	const now = (over: Partial<NowView> = {}): NowView => ({
		turnId: 't-1',
		singer: theo,
		partner: null,
		song: brightside,
		state: 'playing',
		startedAt: '2026-12-04T21:00:00Z',
		positionSec: 83,
		positionAt: '2026-12-04T21:01:23Z',
		durationSec: 222,
		keyShift: 0,
		guideLevel: null,
		lyricsUrl: '/lyrics/s-1',
		canKey: true,
		// T-04 §8: the beat dots need a tempo.
		beat: { bpm: 120, onsetsMs: [], energy: [] },
		...over
	});

	const line = (id: string, part: BuiltLine['part'], ...rows: [string] | [string, string]): BuiltLine => ({
		id,
		rows,
		part
	});
	const solo = [
		line('l1', null, 'Coming out of my cage'),
		line('l2', null, 'And I have been doing just fine'),
		line('l3', null, 'Gotta gotta be down', 'because I want it all'),
		line('l4', null, 'It started out with a kiss'),
		line('l5', null, 'How did it end up like this')
	];
	const duet = [
		line('d1', 'a', 'Coming out of my cage'),
		line('d2', 'b', 'And I have been doing just fine'),
		line('d3', 'both', 'Gotta gotta be down'),
		line('d4', 'a', 'It started out with a kiss')
	];

	const next: TvTurnView = { id: 'n-1', singer: jo, partner: null, song: queen, place: 1 };
	const notice: TvNoticeView = {
		id: 'nt-1',
		key: 'notice.join',
		by: priya,
		at: '2026-12-04T21:01:20Z',
		// The stage drops a notice at its expiry (#2411), so the gallery's stays up.
		expiresAt: '2099-01-01T00:00:00Z'
	};
	// One that ends 5 min after the page loads: a probe moves the clock past it.
	const loaded = Date.now();
	const ending: TvNoticeView = { ...notice, id: 'nt-2', expiresAt: new Date(loaded + 5 * 60_000).toISOString() };
	// Two that arrive 6 min after load, once the stage has sat idle: one for 5 s, one already expired.
	const ARRIVE_MS = 6 * 60_000;
	let late = $state<TvNoticeView[]>([]);
	let stale = $state<TvNoticeView[]>([]);
	setTimeout(() => {
		const at = Date.now();
		late = [{ ...notice, id: 'nt-3', at: new Date(at).toISOString(), expiresAt: new Date(at + 5_000).toISOString() }];
		stale = [{ ...notice, id: 'nt-4', expiresAt: new Date(loaded + 60_000).toISOString() }];
	}, ARRIVE_MS);

	// A fixed 21-module pattern with the three finder squares, as one path (the server's QR is one path too).
	const qrSize = 21;
	const qrPath = (() => {
		const on = (x: number, y: number) => {
			const finder = (fx: number, fy: number) => {
				const dx = x - fx;
				const dy = y - fy;
				if (dx < 0 || dy < 0 || dx > 6 || dy > 6) return null;
				const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
				return ring !== 2;
			};
			const f = finder(0, 0) ?? finder(14, 0) ?? finder(0, 14);
			return f ?? (x * 7 + y * 13 + x * y) % 3 === 0;
		};
		let d = '';
		for (let y = 0; y < qrSize; y++) for (let x = 0; x < qrSize; x++) if (on(x, y)) d += `M${x} ${y}h1v1h-1z`;
		return d;
	})();
	const room = { code: 'PINE42', qrPath, qrSize };

	const base = { now: now(), lines: solo, current: 1, sung: 0.45, phase: 'peak', nextUp: next, room } as const;

	// ENC-TVF-010's live case: a timed song (a 40-character line, a 64-letter word, a 6 s gap) on a clock the page's
	// tests drive. `seek`, `pause` and `play` are the room's; `drift` moves the clock without telling the engine.
	const timed = (start: number, ...words: string[]): LyricLine => {
		const w = words.map((word, i) => ({ word, start: start + i * 0.6, end: start + i * 0.6 + 0.5 }));
		return { start, end: w.at(-1)!.end, text: words.join(' '), words: w };
	};
	const doc: LyricsDoc = {
		language: 'en',
		words: [],
		lines: [
			timed(1, 'Coming', 'out', 'of', 'my', 'cage'),
			timed(4.5, 'And', 'I', 'have', 'been', 'doing', 'just', 'fine', 'tonight'),
			timed(10, 'Gotta', 'gotta', 'be', 'down'),
			timed(19, 'X'.repeat(64)),
			timed(22, 'It', 'started', 'out', 'with', 'a', 'kiss')
		]
	};
	const live = buildLines(doc, false);
	let liveAt = $state(0);
	let liveCount = $state<number | null>(null);
	let engine = $state.raw<LyricsEngine | null>(null);
	/** A live case's engine on a clock the page's tests drive as `window[name]`. */
	type Live = Pick<Parameters<typeof createLyricsEngine>[0], 'lines' | 'onLine' | 'onCount'>;
	const drive = (name: string, o: Live) => {
		let at = 0;
		let since = performance.now();
		let playing = true;
		const songSec = () => (playing ? at + (performance.now() - since) / 1000 : at);
		const clock = {
			songSec,
			get playing() {
				return playing;
			}
		};
		const set = (sec: number) => ((at = sec), (since = performance.now()));
		const e = createLyricsEngine({ clock, ...o });
		(window as unknown as Record<string, object>)[name] = {
			now: songSec,
			seek: (sec: number) => (set(sec), e.resync()),
			drift: (ms: number) => set(songSec() + ms / 1000),
			pause: () => (set(songSec()), (playing = false)),
			play: () => (set(at), (playing = true))
		};
		return e;
	};
	onMount(() => {
		const e = (engine = drive('encLyricClock', {
			lines: live,
			onLine: (i) => (liveAt = i),
			onCount: (s) => (liveCount = s)
		}));
		return () => e.destroy();
	});

	// #5492's live case (`?case=live-reading` only): readings that fill with the words (`READING_DOC`), driven as
	// `window.encReadingClock`.
	const reading = buildLines(parseLyricsDoc(READING_DOC)!, false);
	const readingCase = page.url.searchParams.get('case') === 'live-reading';
	let readingAt = $state(0);
	let readingEngine = $state.raw<LyricsEngine | null>(null);
	onMount(() => {
		if (!readingCase) return;
		const e = (readingEngine = drive('encReadingClock', {
			lines: reading,
			onLine: (i) => (readingAt = i),
			onCount: () => {}
		}));
		return () => e.destroy();
	});

	// #5641's live case (`?case=live-wrap` only): lines whose rows the fit wraps (`WRAP_DOC`), driven as
	// `window.encWrapClock`. Built for the frame's text size, as T-04 builds for the TV's root size.
	const wrap = buildLines(WRAP_DOC, false, { fontScale: parseFrameParams(page.url.searchParams).text / 100 });
	const wrapCase = page.url.searchParams.get('case') === 'live-wrap';
	let wrapAt = $state(0);
	let wrapEngine = $state.raw<LyricsEngine | null>(null);
	onMount(() => {
		if (!wrapCase) return;
		const e = (wrapEngine = drive('encWrapClock', { lines: wrap, onLine: (i) => (wrapAt = i), onCount: () => {} }));
		return () => e.destroy();
	});

	// T-04's cheer lane (#5110). A lane floats only the bursts that come after it paints, so each case starts empty
	// and `window.encCheers(name)` sends it its bursts: one, four (one chip "+3"), or ten for the fountain and meter.
	// Nothing flies on load, so the stage's motion and layout checks read the lanes at rest.
	const names = Object.fromEntries([theo, jo, priya, sam].map((p) => [p.id, { firstName: p.firstName }]));
	const KINDS = ['clap', 'love', 'fire', 'star', 'again'] as const;
	const burst = (n: number) =>
		Array.from({ length: n }, (_, i) => ({
			kind: KINDS[i % KINDS.length]!,
			by: { singerId: [jo, priya, sam][i % 3]!.id },
			at: new Date(Date.now() + i).toISOString()
		}));
	const CHEERS = { 'cheers-one': 1, 'cheers-merged': 4, 'cheers-dense': 10, 'cheers-hype': 10 } as const;
	type CheerCase = keyof typeof CHEERS;
	let sent = $state<Partial<Record<CheerCase, ReactionBurst[]>>>({});
	onMount(() => {
		(window as unknown as { encCheers: (c: CheerCase) => void }).encCheers = (c) => (sent[c] = burst(CHEERS[c]));
	});
	const lane = (c: CheerCase | 'cheers-empty', extra: { hype?: boolean; dense?: boolean } = {}) => ({
		...base,
		get cheers() {
			return { recent: c === 'cheers-empty' ? [] : (sent[c] ?? []), names, ...extra };
		}
	});
	const alex: PersonView = { ...person('p-alex', 'Alex', 1), isHost: true };

	// The frame's phase toggle drives the stage's own phase rules (beat dots off at late night).
	const phase = $derived(parseFrameParams(page.url.searchParams).phase);

	const states: { name: string; props: ComponentProps<typeof LyricStage> }[] = [
		{ name: 'singing', props: base },
		{
			name: 'duet',
			props: { ...base, now: now({ partner: sam, song: { ...brightside, duet: true } }), lines: duet, current: 2 }
		},
		{ name: 'get-ready', props: { ...base, now: now({ positionSec: 207 }) } },
		{ name: 'paused', props: { ...base, now: now({ state: 'paused', pausedBy: sam }) } },
		{ name: 'instrumental', props: { ...base, now: now({ state: 'instrumental' }), current: 2, instrumentalSec: 14 } },
		{ name: 'no-lyrics', props: { ...base, now: now({ lyricsUrl: null }), lines: null } },
		// A duet next: the widest Up next beside the chip (#5376).
		{
			name: 'slow-network',
			props: {
				...base,
				slow: true,
				nextUp: { ...next, partner: priya },
				onScreen: { ...ON_SCREEN_DEFAULT, next: 'always' }
			}
		},
		{ name: 'reconnecting', props: { ...base, reconnecting: true } },
		{ name: 'room-notice', props: { ...base, notices: [notice] } },
		{ name: 'room-notice-ends', props: { ...base, notices: [ending] } },
		{
			name: 'room-notice-late',
			props: {
				...base,
				get notices() {
					return late;
				}
			}
		},
		{
			name: 'room-notice-stale',
			props: {
				...base,
				get notices() {
					return stale;
				}
			}
		},
		{ name: 'nobody-next', props: { ...base, nextUp: null } },
		// #4304: only Theo's own next turn waits. With Next up on `always` the label is on screen; in its last 20 s the
		// pill reads Get ready, as for anyone (the prototype's nextUpHTML).
		{
			name: 'then-again',
			props: { ...base, nextUp: { ...next, singer: theo }, onScreen: { ...ON_SCREEN_DEFAULT, next: 'always' } }
		},
		// 1699's nit: Jo's duet with Theo, who is singing now, is also Theo's own next turn.
		{
			name: 'then-again-duet',
			props: { ...base, nextUp: { ...next, partner: theo }, onScreen: { ...ON_SCREEN_DEFAULT, next: 'always' } }
		},
		// #4305: Jo's turn leads the line while Jo picks another song.
		{
			name: 'next-picking',
			props: { ...base, nextUp: { ...next, picking: true }, onScreen: { ...ON_SCREEN_DEFAULT, next: 'always' } }
		},
		// In the last 20 s a picking singer has no song to get ready for: still Next up.
		{
			name: 'next-picking-soon',
			props: {
				...base,
				nextUp: { ...next, picking: true },
				now: now({ positionSec: 207 }),
				onScreen: { ...ON_SCREEN_DEFAULT, next: 'always' }
			}
		},
		{ name: 'then-again-soon', props: { ...base, nextUp: { ...next, singer: theo }, now: now({ positionSec: 207 }) } },
		{ name: 'last-song', props: { ...base, nextUp: null, lastCall: true } },
		{ name: 'words-only', props: { ...base, variant: 'words' } },
		{ name: 'words-duet', props: { ...base, variant: 'words', now: now({ partner: sam }), lines: duet, current: 2 } },
		{ name: 'cheers-empty', props: lane('cheers-empty') },
		{ name: 'cheers-one', props: lane('cheers-one') },
		{ name: 'cheers-merged', props: lane('cheers-merged') },
		{ name: 'cheers-dense', props: lane('cheers-dense', { dense: true }) },
		{ name: 'cheers-hype', props: lane('cheers-hype', { hype: true }) },
		// The bottom band's host chip (TVS-20): Alex hosts, with Skip and Playback locked. No one is next, so the chip
		// has the room it gives up to a Next up title (R4C-26).
		{ name: 'host-locks', props: { ...base, nextUp: null, host: alex, locks: ['playback', 'skip'] } }
	];
</script>

<div class="states">
	<!-- ENC-TVF-010: the engine on a song clock the page's tests drive (`window.encLyricClock`). -->
	{#if wrapCase}
		<figure class="screen" data-case="live-wrap">
			<LyricStage {...base} lines={wrap} current={wrapAt} sung={0} now={now()} engine={wrapEngine} phase={phase} />
		</figure>
	{:else if !readingCase}
		<figure class="screen" data-case="live">
			<LyricStage
				{...base}
				lines={live}
				current={liveAt}
				sung={0}
				instrumentalSec={liveCount ?? 0}
				now={now({ state: liveCount === null ? 'playing' : 'instrumental' })}
				engine={engine}
				phase={phase}
			/>
		</figure>
	{/if}
	{#if readingCase}
		<figure class="screen" data-case="live-reading">
			<LyricStage
				{...base}
				lines={reading}
				current={readingAt}
				sung={0}
				now={now()}
				engine={readingEngine}
				phase={phase}
			/>
		</figure>
	{/if}
	<!-- `?case=live` shows the live case alone, so the perf pass traces one stage. -->
	{#if page.url.searchParams.get('case') !== 'live' && !readingCase && !wrapCase}
		{#each states as s (s.name)}
			<figure class="screen" data-case={s.name}>
				<LyricStage {...s.props} phase={phase} />
			</figure>
		{/each}
	{/if}
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-base);
	}
	/* One full-bleed TV screen per state, the frame's whole 960 x 540 (a frame box, TV-01), with the safe area (TV-05). */
	.screen {
		inline-size: 100vw;
		block-size: 56.25vw;
		margin: 0 0 0 calc(50% - 50vw);
		padding: var(--enc-size-tv-safe-y) var(--enc-size-tv-safe-x);
		box-sizing: border-box;
		background: var(--enc-color-bg);
	}
</style>
