<!-- C11 LyricStage (02 C11, T-04, T-14): TopBand / lyrics / BottomBand, or centred words only. Static shell: the
     engine (ENC-TVF-010) feeds it built lines and the clock; the gallery feeds it fixtures. -->
<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import TvKeyStrip from '../singing/TvKeyStrip.svelte';
	import { t } from '$lib/copy/en-tv';
	import { mmss } from '$lib/copy/format';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import type { Phase, ReactionBurst, RoomControl, TvLyricsSettings, TvOnScreenSettings } from '$lib/party/tv-view';
	import type { NowView, PersonView, TvNoticeView, TvTurnView } from '$lib/party/types';
	import BottomBand from './BottomBand.svelte';
	import LyricRow from './LyricRow.svelte';
	import TopBand from './TopBand.svelte';
	import { holdWhilePaused, retime, topNotices as topNoticesOf } from './pausedNotices';
	import type { BuiltLine, StageRoom } from './types';
	import type { LyricsEngine, SongClock } from './lyricsEngine';
	import CheerLayer from './CheerLayer.svelte';
	import { ON_SCREEN_DEFAULT } from '../on-screen';
	import { LYRICS_DEFAULT, lookStyle, shownLines } from './lyric-look';
	import StageViz from './StageViz.svelte';
	import { motion } from '$lib/design/motion';
	import { beatMsOf } from '$lib/beat';
	import { easings } from '$lib/design/tokens';

	/** `--enc-motion-easing-out`, as its string: the TV bundle animates by WAAPI (no svelte/transition, #3638), which
	    takes no var(). */
	const GLIDE_EASING = easings.out;

	let {
		now,
		lines,
		current = 0,
		sung = 0,
		instrumentalSec = 0,
		variant = 'stage',
		notices = [],
		nextUp = null,
		lastCall = false,
		phase,
		slow = false,
		reconnecting = false,
		room,
		engine = null,
		clock = null,
		segment = '',
		onScreen = ON_SCREEN_DEFAULT,
		cheers,
		look = LYRICS_DEFAULT,
		viz = null,
		reading = true,
		translate = false,
		flicker = false,
		host = null,
		locks = [],
		band,
		duetKeyMs = 0
	}: {
		now: NowView;
		/** null: the song has no lyrics. */
		lines: BuiltLine[] | null;
		/** The line being sung; while instrumental, the next one to sing. */
		current?: number;
		sung?: number;
		instrumentalSec?: number;
		variant?: 'stage' | 'words';
		notices?: TvNoticeView[];
		nextUp?: TvTurnView | null;
		lastCall?: boolean;
		phase: Phase;
		slow?: boolean;
		reconnecting?: boolean;
		room: StageRoom;
		/** ENC-TVF-010: the live engine; it wipes the rows and moves `current`. Without it `sung` is a still frame. */
		engine?: LyricsEngine | null;
		/** T-04 live: the song clock and its segment, for the bottom band's progress and time (TV-69). */
		clock?: SongClock | null;
		segment?: string;
		/** D-44's `tvOnScreen` (the room's `settings`), applied at once. */
		onScreen?: TvOnScreenSettings;
		/** T-04's cheer lane: the song's newest bursts and the first names they point at (D-06). */
		cheers?: {
			recent: readonly ReactionBurst[];
			names: Readonly<Record<string, { firstName: string }>>;
			/** D-48 `hype-meter` on: the lane's meter and flare. */
			hype?: boolean;
			/** D-48 `dense-cheers` on: the lane's cheer fountain. */
			dense?: boolean;
		};
		/** D-44's `tvLyrics` as the screen applies it: T04Stage hands a change on from the next lyric line. */
		look?: TvLyricsSettings;
		/** D-44 `tvBehind: 'viz'`: the band behind the lyrics, live with the box's `beat-visualizer` extra (D-48). */
		viz?: { live: boolean; energy: readonly number[] } | null;
		/** The room's Romanization (proposal 46, on by default) and Translation (proposal 49) switches. */
		reading?: boolean;
		translate?: boolean;
		/** D-48 `glow-flicker` on: the top band's lit ring flickers once as the stage arrives (#3073). */
		flicker?: boolean;
		/** The room's host and its locks, for the bottom band's host chip (TVS-20, #4303). */
		host?: PersonView | null;
		locks?: RoomControl[];
		/** ENC-NGTV-004: the next-gen header (TvHeader) in the top band's place. With it the stage is the header and the
		    lyric box alone: no bottom band and no cheer lane (the header's middle column has the cheers), and a duet's
		    rows are marked by shape. Without it, T-04 as shipped. It is handed the room notices the top band would show.
		    Interim until #6055: with `cheers` given, the cheer lane stays beside the lyrics. */
		band?: Snippet<[readonly TvNoticeView[], (up: boolean) => void]>;
		/** With `band`: how long a duet's key shows above the lyrics as the turn starts (tv.md §4, ~3 s); 0, none. */
		duetKeyMs?: number;
	} = $props();

	// AT-TV-12: the key shows for its time from the turn's start, over the lyric box's top; it lays nothing out.
	// Keyed on the turn and whether it is a duet, not on `now` itself: every delta (a pause, a break, a join) brings a
	// fresh `now`, and the key must not come back for those.
	const keyTurn = $derived(now.turnId);
	const keyDuet = $derived(!!now.partner);
	const keyBand = $derived(!!band);
	let keyUp = $state(false);
	$effect(() => {
		void keyTurn;
		const on = keyBand && keyDuet && duetKeyMs > 0;
		keyUp = on;
		if (!on || !Number.isFinite(duetKeyMs)) return;
		const id = setTimeout(() => (keyUp = false), duetKeyMs);
		return () => clearTimeout(id);
	});

	const words = $derived(variant === 'words');
	const nextGen = $derived(!!band && !words);
	const lane = $derived(!words && (!nextGen || !!cheers));
	const instrumental = $derived(now.state === 'instrumental');
	const paused = $derived(now.state === 'paused');
	const beatMs = $derived(beatMsOf(now.beat?.bpm));
	// "Then again" when the next turn's song, singer or partner is on stage: derive.ts nextUpOf's `again` rule.
	const onStage = $derived([now.singer.id, ...(now.partner ? [now.partner.id] : [])]);

	// While paused, T-06's Paused band is over the top band and wins: a room notice live then waits (the top band shows
	// none), and on resume gets its whole window (its own `at` → `expiresAt` length) from the resume, so none is lost.
	let held = $state.raw<TvNoticeView[]>([]);
	let resumed = $state.raw<TvNoticeView[]>([]);
	$effect(() => {
		// What the top band would show: a copy still running from an earlier resume is held again by the next pause.
		const showing = topNoticesOf(resumed, notices);
		const isPaused = paused;
		untrack(() => {
			if (isPaused) held = holdWhilePaused(held, showing, Date.now());
			else if (held.length) {
				resumed = retime(held, Date.now());
				held = [];
			}
		});
	});
	const topNotices = $derived(paused ? [] : topNoticesOf(resumed, notices));
	// TVS-34a: the visualizer's canvas goes while something covers it (the Paused band, or a notice in the top band's
	// title place); the still band stays.
	let noticeUp = $state(false);
	const vizLive = $derived(!!viz?.live && !paused && !noticeUp);
	// The lines around the one being sung are the room's (`look.lines`); T-14 has no far-ahead line.
	const shown = $derived(shownLines(lines, current, { instrumental, words, lines: look.lines }));
	// `line`: the line lights whole, no word wipe. shortcut: `bounce` draws as `fill` until the ball is built (#2558).
	const wipe = $derived(look.style !== 'line');
	// The rows are re-made when the look changes, so each is measured again in its new size, face and case.
	const lookKey = $derived(`${look.size}|${look.font}|${look.caps}|${look.style}`);
	// As the old TV drew them: with readings on, each line's reading under it and the sung line's English in a bar
	// below the lyrics; with none, the English takes the reading's place. The far-ahead line gets neither.
	const readings = $derived(reading && !!lines?.some((l) => l.reading));
	const subOf = (line: BuiltLine, role: string) =>
		role === 'far' ? undefined : readings ? line.reading : translate ? line.english : undefined;
	const bar = $derived(readings && translate && !instrumental ? lines?.[current]?.english : undefined);
	// #5492, T-04 §8 (DL-BLD-200): the reading fills with the words as the lit line's second wipe pair, only while no
	// extra is live on the stage; with one, its layer budget is spent and the reading stays still.
	const fillReading = $derived(readings && !cheers?.hype && !cheers?.dense && !viz?.live && !flicker);
	const time = $derived(mmss(instrumentalSec));
	const instrumentalText = $derived(t.tv.t04.instrumental(instrumentalSec));

	// fitLys (T-04 §3): when the stack does not fit, hide the far-ahead line, then the previous one, then fold further
	// (below) so the sung words never clip. Runs on resize, a line change, a pause or either switch, never per frame.
	let region: HTMLElement | undefined = $state();

	// #3678: a line change moves the stack by the fold above (each row keeps its element), so each row that stays
	// glides from where it was, and grows from the dim size as it becomes the sung line; a row new to the stack fades in
	// with it. FLIP on the row's own transform and opacity (T-04 §8), from the layout box, not the moving one: a change
	// mid-glide starts from that row's laid-out place. None under reduced motion, nor for a stack all new (a first mount
	// or a look re-make).
	const placed = new WeakMap<Element, { top: number; height: number }>();
	const gliding = new Set<Animation>();
	const play = (r: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
		const a = r.animate(frames, opts);
		gliding.add(a);
		a.onfinish = a.oncancel = () => gliding.delete(a);
	};
	const glide = (el: HTMLElement, move: boolean) => {
		const rows = [...el.children].filter((r): r is HTMLElement => r instanceof HTMLElement && r.matches('.ly'));
		const now = rows.map((r) => ({ r, top: r.offsetTop, height: r.offsetHeight, was: placed.get(r) }));
		for (const p of now) placed.set(p.r, { top: p.top, height: p.height });
		const ms = move ? motion.ms('ui') : 0;
		const kept = now.filter((p) => p.was && p.height && p.was.height);
		if (!ms || !kept.length) return;
		const opts = { duration: ms, easing: GLIDE_EASING };
		let shift = 0;
		for (const { r, top, height, was } of kept) {
			const dy = was!.top - top;
			const s = was!.height / height;
			if (Math.abs(dy) < 0.5 && Math.abs(s - 1) < 0.01) continue;
			shift = dy;
			play(r, [{ transform: `translateY(${dy}px) scale(${s})` }, { transform: 'none' }], opts);
		}
		if (!shift) return;
		const enter = [
			{ transform: `translateY(${shift}px)`, opacity: 0 },
			{ transform: 'none', opacity: 1 }
		];
		for (const { r, height, was } of now) if (!was && height) play(r, enter, opts);
	};
	$effect(() => {
		void shown;
		// Paused, the lines sit closer (no size change for the observer to see), so a pause or a resume fits again; a TV
		// that loaded paused then fits at the resume.
		void paused;
		// A reading or the English in its place makes the rows taller inside a region of the same size.
		void readings;
		void translate;
		const el = region;
		if (!el) return;
		// The stack is centred, so overflow spills both ways; scrollHeight misses the top half. Measure the rows, by
		// their text as well as their box: at the lyric line-height the glyphs reach a pixel or two past the row, and a
		// stack that fits by its boxes alone still cuts the first row's text at the region's edge.
		const extent = (row: Element) => {
			const text = document.createRange();
			text.selectNodeContents(row);
			const a = row.getBoundingClientRect();
			const b = text.getBoundingClientRect();
			return { top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) };
		};
		/** The shown stack's height, by its first and last line. */
		const span = () => {
			const shown = [...el.children].filter((c) => c.getAttribute('data-fit') !== 'hidden');
			const first = shown.at(0);
			const last = shown.at(-1);
			return first && last ? extent(last).bottom - extent(first).top : 0;
		};
		const overflows = () => span() > el.clientHeight + 0.5;
		const fit = () => {
			// TV-08: a row that still overflows after the split steps down to the dim size, then may wrap; never clips.
			// Every line is read before any is written, so each step costs one layout, not one per line.
			// Every row, not only far and prev: a row is kept as its line moves up (far, next, current), so a far line
			// hidden a moment ago would otherwise stay hidden as next or current. Before the steps read the lines: a line
			// folded away measures 0 wide and would take no step (#5655).
			const all = [...el.querySelectorAll<HTMLElement>('.ly')];
			all.forEach((ly) => {
				ly.removeAttribute('data-fit');
				ly.removeAttribute('data-sub');
				ly.removeAttribute('data-step');
				ly.removeAttribute('data-shrink');
				ly.style.removeProperty('--ly-fit');
			});
			const wide = (ly: HTMLElement) =>
				[...ly.querySelectorAll<HTMLElement>('.row')].some((r) => r.scrollWidth > r.clientWidth + 0.5);
			const dim = all.filter(wide);
			dim.forEach((ly) => ly.setAttribute('data-step', 'dim'));
			dim.filter(wide).forEach((ly) => ly.setAttribute('data-step', 'wrap'));
			// #5492: a filling reading too wide for one line wraps and stays still (LyricRow's `.sub-row`).
			const subs = [...el.querySelectorAll<HTMLElement>('.sub-row')];
			subs.forEach((r) => r.removeAttribute('data-wrap'));
			subs.filter((r) => r.scrollWidth > r.clientWidth + 0.5).forEach((r) => r.setAttribute('data-wrap', ''));
			const rows = (role: string) => el.querySelectorAll<HTMLElement>(`.ly[data-role='${role}']`);
			// Far, then prev; then the next line's reading; then the current line steps down to the dim size, as a row too
			// wide for the region does (TV-08). With readings, the English bar and a big lyric size that can still overflow: the next
			// line goes, and last the current line's reading, so the sung words never clip. Once the stack fits it stops:
			// nothing after changes it (#4345).
			const hide = (role: string, attr: string) => () => rows(role).forEach((r) => r.setAttribute(attr, 'hidden'));
			const folds = [
				hide('far', 'data-fit'),
				hide('prev', 'data-fit'),
				hide('next', 'data-sub'),
				() => rows('cur').forEach((r) => r.hasAttribute('data-step') || r.setAttribute('data-step', 'dim')),
				hide('next', 'data-fit'),
				hide('cur', 'data-sub')
			];
			for (const fold of folds) {
				if (!overflows()) break;
				fold();
			}
			// #5641: a line of many rows can be taller than the region on its own, even at the dim size: it
			// shrinks below the dim size until it fits, never clips (TV-08). The row gap doesn't scale, so it measures again.
			const ly = rows('cur')[0];
			for (let i = 0; ly && i < 3 && overflows(); i++) {
				const was = Number(ly.style.getPropertyValue('--ly-fit') || 1);
				ly.setAttribute('data-shrink', '');
				ly.style.setProperty('--ly-fit', String(Math.floor(((was * el.clientHeight) / span()) * 1000) / 1000));
			}
		};
		// Every fold runs from the observer: a new one always reports once, after the frame's layout and before its paint,
		// so its first read finds layout done and the task that changed the rows forces none (#3077, #3603). Only a fold
		// step that changes the rows lays out again. Later reports fold only when the region's size changed.
		let size: string | null = null;
		const ro = new ResizeObserver(() => {
			const now = `${el.clientWidth}x${el.clientHeight}`;
			if (now === size) return;
			// Only the first report follows a change to the rows; a later one is the panel resizing, whose rows have no
			// old place to glide from (a 1080p-sized row drawn on a 720p panel spills past its edge).
			const moved = size === null;
			// A resize snaps (#3796): a glide still running ends before the fit measures rows through its stale transforms.
			if (!moved) [...gliding].forEach((a) => a.cancel());
			size = now;
			fit();
			glide(el, moved);
		});
		ro.observe(el);
		return () => ro.disconnect();
	});
</script>

<div
	class="stage"
	data-variant={variant}
	data-state={now.state}
	data-next={nextGen ? '' : undefined}
	data-lane={lane ? '' : undefined}
	style={lookStyle(look)}
>
	{#if band && !words}
		{@render band(topNotices, (up) => (noticeUp = up))}
	{:else if !words}
		<!-- Paused by [Sam] is T-06's band over the scene (NoticeBand), never a second line here. -->
		<TopBand
			singer={now.singer}
			partner={now.partner}
			song={now.song}
			notices={topNotices}
			flicker={flicker}
			onnotice={(up) => (noticeUp = up)}
		/>
	{/if}
	<div class="middle">
		{#if viz && !words}<StageViz live={vizLive} energy={viz.energy} clock={clock} />{/if}
		<div class="lyrics" data-instrumental={instrumental || undefined} bind:this={region}>
			{#if !lines}
				<div class="none">
					<!-- The top band names the song, so the title shows here only while nothing does: Words only (T-14), or
					  while a room notice takes the top band's title place. The Paused band sits over it and leaves it. -->
					<!-- The header's Paused state leaves no Song · Artist either, unlike the old top band (#6054). -->
					{#if words || noticeUp || (nextGen && paused)}<p class="none-title" data-song-meta>{now.song.title}</p>{/if}
					{#if !words}<p class="none-sing">{t.tv.t04.singOut}</p>{/if}
					<p class="none-line">{t.tv.t04.noLyrics}</p>
				</div>
			{:else}
				{#snippet instrumentalRow()}
					<p class="ly instrumental" data-role="cur">
						<Music />
						<span>{instrumentalText.slice(0, -time.length)}</span><span
							class="count"
							style:--chars={time.length}
							data-damage-exempt="instrumental-time">{time}</span
						>
					</p>
				{/snippet}
				{#each shown as s (`${s.line.id}|${lookKey}`)}
					{#if instrumental && s.role === 'next'}{@render instrumentalRow()}{/if}
					<LyricRow
						line={s.line}
						role={s.role}
						singer={now.singer}
						partner={now.partner}
						sung={s.role === 'cur' ? (wipe ? sung : 1) : 0}
						engine={wipe ? engine : null}
						sub={subOf(s.line, s.role)}
						fillSub={fillReading}
						marks={nextGen}
					/>
				{/each}
				<!-- DL-BLD-197: the outro has no next line, so its row follows the last sung one. -->
				{#if instrumental && !lines[current]}{@render instrumentalRow()}{/if}
			{/if}
		</div>
		{#if bar}{#key current}<p class="english">{bar}</p>{/key}{/if}
		{#if nextGen && keyUp && now.partner}
			<div class="above"><TvKeyStrip singer={now.singer} partner={now.partner} /></div>
		{/if}
		{#if lane}
			<CheerLayer
				on={onScreen.cheers}
				recent={cheers?.recent}
				names={cheers?.names}
				phase={phase}
				turnId={now.turnId}
				hype={cheers?.hype}
				dense={cheers?.dense}
			/>
		{/if}
	</div>
	{#if !words && !nextGen}
		<BottomBand
			position={now.positionSec}
			durationSec={now.durationSec}
			nextUp={nextUp}
			again={!!nextUp &&
				(nextUp.song.id === now.song.id || onStage.some((id) => id === nextUp.singer.id || id === nextUp.partner?.id))}
			lastCall={lastCall}
			phase={phase}
			slow={slow}
			reconnecting={reconnecting}
			paused={paused}
			beatMs={beatMs}
			room={room}
			clock={clock}
			segment={segment}
			onScreen={onScreen}
			host={host}
			locks={locks}
		/>
	{/if}
</div>

<style>
	.stage {
		display: grid;
		/* The top band, the lyrics, the bottom band. Paused by is T-06's band over the scene, so no row of its own: an
		   empty row would still cost a row gap the lyrics need. */
		grid-template-rows: auto minmax(0, 1fr) auto;
		grid-template-columns: minmax(0, 1fr);
		row-gap: var(--enc-space-base);
		block-size: 100%;
		min-width: 0;
		color: var(--enc-color-text-primary);
	}
	.stage > :global(header) {
		grid-row: 1;
	}
	.stage > :global(footer) {
		grid-row: 3;
	}
	.stage[data-variant='words'] {
		grid-template-rows: minmax(0, 1fr);
	}
	/* The lyrics and the cheer lane (DL-BLD-51): 864 less the 150 lane and its 16 gap leaves the lyrics 698. */
	.middle {
		grid-row: 2;
		display: grid;
		grid-template-columns: minmax(0, 1fr) 9.375rem;
		grid-template-rows: minmax(0, 1fr) auto;
		column-gap: var(--enc-space-base);
		min-block-size: 0;
	}
	[data-variant='words'] .middle {
		grid-row: 1;
		grid-template-columns: minmax(0, 1fr);
	}
	/* ENC-NGTV-004: the next-gen header and the lyric box, the whole width (tv.md §4 Singing). The box keeps its rect in
	   every header state and with the duet key up: the key sits over its top edge (AT-TV-11, AT-TV-12). */
	.stage[data-next] {
		grid-template-rows: auto minmax(0, 1fr);
	}
	[data-next]:not([data-lane]) .middle {
		grid-template-columns: minmax(0, 1fr);
	}
	.above {
		position: absolute;
		inset-block-start: var(--enc-space-xl);
		inset-inline-start: 0;
		z-index: 2;
	}
	/* The English bar (proposal 49) takes a row under the lyrics; the lane keeps the whole height beside both. */
	.lyrics {
		grid-row: 1;
		grid-column: 1;
	}
	.middle > :global(.lane) {
		grid-row: 1 / -1;
	}
	.english {
		grid-row: 2;
		grid-column: 1;
		justify-self: start;
		max-inline-size: 100%;
		margin: var(--enc-space-sm) 0 0;
		padding: var(--enc-space-2xs) var(--enc-space-base);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-raised);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-body);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	[data-variant='words'] .english {
		justify-self: center;
		text-align: center;
	}
	/* Painted last, above the lane and the bands: nothing is painted after the running wipe, so the compositor
	   promotes nothing else for overlap (T-04 §8, ≤ 4 layers). */
	.middle,
	.lyrics {
		position: relative;
		z-index: 1;
	}
	/* The cheer lane paints last of all: its one chip in flight (TVS-28b's flourish) then promotes nothing after it. */
	.middle > :global(.lane) {
		z-index: 2;
	}
	.lyrics {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: center;
		gap: var(--enc-space-md);
		min-block-size: 0;
		overflow: hidden;
		contain: layout paint;
	}
	/* Paused (T-06's band over the top band), the lines sit a little closer, so current and next fit under it. */
	[data-state='paused'] .lyrics {
		gap: var(--enc-space-xs);
	}
	[data-variant='words'] .lyrics {
		gap: var(--enc-space-xl);
		justify-items: center;
		text-align: center;
		/* A row is as wide as its words (LyricRow), so a two-row line's rows centre themselves. */
		--ly-row-align: center;
	}
	/* A line's glide grows it from its top start (#3678); centred words grow from their top middle. */
	.lyrics > :global(.ly) {
		transform-origin: 0 0;
	}
	[data-variant='words'] .lyrics > :global(.ly) {
		transform-origin: 50% 0;
	}
	.lyrics :global(.ly[data-fit='hidden']),
	.lyrics :global(.ly[data-sub='hidden'] .sub) {
		display: none;
	}
	.instrumental {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-lyric);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-snug);
	}
	.instrumental :global(svg) {
		flex: none;
		inline-size: 1em;
		block-size: 1em;
		color: var(--enc-color-accent-late);
	}
	/* TV-77: under the count, the upcoming lines' text.dim measured 4.43 : 1, so they take DL-BLD-171's duet step. */
	.lyrics[data-instrumental] :global(.ly:is([data-role='next'], [data-role='far'])) {
		color: var(--enc-color-text-secondary);
	}
	/* TV-74: a damage-exempt box, its own paint layer so its tick repaints it alone; a fixed width (its characters at
	   tabular 1ch each), so a tick lays nothing out either. All `text.primary`, as the line (TV-77, DL-BLD-174:
	   secondary measured 4.43 : 1 here). */
	.count {
		position: relative;
		display: inline-block;
		inline-size: calc(var(--chars) * 1ch);
		white-space: nowrap;
		color: var(--enc-color-text-primary);
		font-variant-numeric: tabular-nums;
	}
	.none {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.none p {
		margin: 0;
	}
	.none-title {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-lyric);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-snug);
	}
	.none-sing {
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-semibold);
	}
	.none-line {
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-body);
		color: var(--enc-color-text-secondary);
	}
</style>
