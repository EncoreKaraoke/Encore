<!-- G-24 §3.3's lyric lines (#3694), moving as the TV's do since #3684: the line being sung and the next, each in rows
     split to fit the card, the sung colour revealed by a word-timed translateX wipe in % of the row's own width (TV-21's
     clip and mirror, on WAAPI) that the song clock drives. At a line change the lines glide up (FLIP on transform and
     opacity only) and the sung line leaves lit. Under reduced motion the lines move at once; the wipe still runs. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { LyricLine, Now } from '$lib/contract/state';
	import { motion } from '$lib/design/motion';
	import { party } from '$lib/party/store.svelte';
	import { joinWords, measureEdges, rowKeyframes, splitRows, type RowTiming } from '$lib/lyrics/rows';
	import { lineWords, lyricAt, positionAt } from './singing';

	interface Props {
		lines: readonly LyricLine[];
		now: Pick<Now, 'state' | 'positionSec' | 'positionAt' | 'durationSec'>;
		/** G-35's Bigger lyrics on my phone: the sung line at × 1.35. */
		big?: boolean;
	}
	let { lines, now, big = false }: Props = $props();

	/** `--enc-motion-easing-out`, for WAAPI, which takes no var(). */
	const GLIDE_EASING = 'cubic-bezier(0.16, 1, 0.3, 1)';
	/** How often the wipe is checked against the clock, and the drift it leaves alone (the TV's TV-22 rule). */
	const CHECK_MS = 250;
	const DRIFT_MS = 50;
	/** How long a row's wipe holds lit past its last word, for a check to pause it there (the TV's #3611 hold). */
	const HOLD_SEC = 0.5;

	// The playhead on core's clock (#3586), read when it is needed: the line on show moves at each line's own start (a
	// timer to the next one), not on a 250 ms tick, and each playback delta reads it again.
	const read = () => positionAt(now, party.serverNow());
	let sec = $state(read());
	$effect(() => {
		void [now.state, now.positionSec, now.positionAt];
		sec = read();
	});
	const at = $derived(lyricAt(lines, sec));
	const index = $derived(at.index);
	$effect(() => {
		const next = at.next;
		if (!next || now.state !== 'playing') return;
		const id = setTimeout(() => (sec = read()), Math.max(0, next.startMs - read() * 1000) + 5);
		return () => clearTimeout(id);
	});

	// Each line's rows: one, or two split near its middle (TV-08's split) when it is wider than the card at the sung
	// size. By measure, not a character count, since the card's width and the phone's text size vary. A row still too
	// wide wraps as a last resort.
	const words = $derived(lines.map(lineWords));
	let split = $state.raw<readonly number[]>([]);
	let wrap = $state.raw<readonly string[]>([]);
	const rows = $derived(words.map((w, i) => splitRows(w, split.includes(i) ? 0 : Infinity)));
	let stack = $state<HTMLElement | null>(null);
	let probe = $state<HTMLElement | null>(null);
	$effect(() => {
		const el = stack;
		const p = probe;
		const texts = words.map((w) => joinWords(w));
		if (!el || !p) return;
		// A reference text the observer watches: the probe is back to it after each measure, so only a change of the
		// sung size (G-35's switch, 130 % text) or the card's width reports.
		const REF = 'MMMMMMMMMM';
		// Only a new width or sung size measures again: the card grows and shrinks with its lines at each change, and a
		// measure of every line then cost a 300 ms frame (#3694's frame timing).
		let seen = '';
		const measure = () => {
			const room = el.clientWidth + 0.5;
			const key = `${room}|${p.getBoundingClientRect().width}`;
			if (key === seen) return;
			seen = key;
			const width = (text: string) => ((p.textContent = text), p.getBoundingClientRect().width);
			const s: number[] = [];
			const w: string[] = [];
			texts.forEach((text, i) => {
				if (width(text) <= room) return;
				s.push(i);
				splitRows(words[i]!, 0).forEach((r, j) => width(r.text) > room && w.push(`${i}:${j}`));
			});
			p.textContent = REF;
			if (s.join() !== split.join()) split = s;
			if (w.join() !== wrap.join()) wrap = w;
		};
		p.textContent = REF;
		const ro = new ResizeObserver(() => untrack(measure));
		ro.observe(el);
		ro.observe(p);
		return () => ro.disconnect();
	});

	// The lines on show: the one before (leaving, lit), the sung one and the next. Before the first line the sung slot
	// is an empty one (-1), so the card holds its height.
	type Role = 'prev' | 'cur' | 'next';
	const shown = $derived.by(() => {
		const out: { i: number; role: Role }[] = [];
		if (index >= 0) out.push({ i: index - 1, role: 'prev' });
		out.push({ i: index, role: 'cur' });
		if (index + 1 < lines.length) out.push({ i: index + 1, role: 'next' });
		return out;
	});

	// The wipe: one clip-and-mirror pair per row of the sung line, made when it becomes the sung line and dropped in the
	// same task as the change, never a frame before it (#3678). Past its last word a row holds, paused and lit through,
	// until the line changes; a later row holds its start until its first word.
	type Pair = { row: RowTiming; anims: [Animation, Animation] };
	let pairs: Pair[] = [];
	const drop = () => {
		for (const p of pairs) for (const a of p.anims) a.cancel();
		pairs = [];
	};
	function sync(force: boolean): void {
		const pos = read();
		const moving = now.state === 'playing';
		for (const p of pairs) {
			const span = Math.max(p.row.end - p.row.start, 0.001) * 1000;
			const want = Math.min((pos - p.row.start) * 1000, span);
			const run = moving && pos < p.row.end;
			const [wipe] = p.anims;
			const flip = run !== (wipe.playState === 'running');
			if (flip) for (const a of p.anims) a[run ? 'play' : 'pause']();
			if (force || flip || Math.abs(Number(wipe.currentTime ?? 0) - want) > DRIFT_MS)
				for (const a of p.anims) a.currentTime = want;
		}
	}
	function arm(el: HTMLElement, i: number): void {
		drop();
		const timing = rows[i]?.map((r) => r.timing) ?? [];
		el.querySelectorAll<HTMLElement>('.ly[data-role="cur"] .row').forEach((row, j) => {
			const t = timing[j];
			const text = row.querySelector('.base')?.firstChild;
			const wipe = row.querySelector<HTMLElement>('.wipe');
			const fill = row.querySelector<HTMLElement>('.fill');
			if (!t || !(text instanceof Text) || !wipe || !fill) return;
			// The text's own box; mid-glide it is scaled, and so are its words, so their shares of it hold.
			const width = text.parentElement?.getBoundingClientRect().width ?? 0;
			const kf = rowKeyframes(t, measureEdges(text, t), width, HOLD_SEC);
			const opts: KeyframeAnimationOptions = {
				duration: (Math.max(t.end - t.start, 0.001) + HOLD_SEC) * 1000,
				easing: 'linear',
				fill: 'backwards'
			};
			pairs.push({ row: t, anims: [wipe.animate(kf.wipe, opts), fill.animate(kf.fill, opts)] });
		});
		sync(true);
	}
	$effect(() => {
		const el = stack;
		const i = index;
		void rows;
		if (!el) return;
		untrack(() => arm(el, i));
		return drop;
	});
	$effect(() => {
		void [now.state, now.positionSec, now.positionAt];
		untrack(() => sync(true));
	});
	$effect(() => {
		const id = setInterval(() => sync(false), CHECK_MS);
		return () => clearInterval(id);
	});

	// A line change glides the lines from their last laid-out places (FLIP, as the TV's stack since #3684): the leaving
	// line up and out, lit, the sung one up (and grown, with Bigger lyrics), the new next one in with them.
	const placed = new WeakMap<Element, { top: number; height: number }>();
	let was = untrack(() => index);
	function glide(el: HTMLElement, moved: boolean): void {
		const all = [...el.querySelectorAll<HTMLElement>(':scope > .ly')].map((r) => ({
			r,
			top: r.offsetTop,
			height: r.offsetHeight,
			before: placed.get(r)
		}));
		for (const p of all) placed.set(p.r, { top: p.top, height: p.height });
		const ms = motion.ms('ui');
		if (!moved || !ms) return;
		const opts = { duration: ms, easing: GLIDE_EASING };
		let shift = 0;
		for (const { r, top, height, before } of all) {
			if (!before || !height || !before.height) continue;
			const dy = before.top - top;
			const s = before.height / height;
			if (Math.abs(dy) < 0.5 && Math.abs(s - 1) < 0.01) continue;
			const from = `translateY(${dy}px) scale(${s})`;
			const leaving = r.dataset.role === 'prev';
			if (!leaving) shift = dy;
			r.animate(
				leaving
					? [
							{ transform: from, opacity: 1 },
							{ transform: 'none', opacity: 0 }
						]
					: [{ transform: from }, { transform: 'none' }],
				opts
			);
		}
		if (!shift) return;
		const enter = [
			{ transform: `translateY(${shift}px)`, opacity: 0 },
			{ transform: 'none', opacity: 1 }
		];
		for (const { r, height, before } of all) if (!before && height) r.animate(enter, opts);
	}
	$effect(() => {
		void shown;
		void rows;
		const el = stack;
		const i = index;
		if (!el) return;
		untrack(() => glide(el, i !== was));
		was = i;
	});
</script>

<div class="stack" class:big={big} bind:this={stack}>
	<span class="probe" aria-hidden="true" bind:this={probe}></span>
	{#each shown as s (s.i)}
		<p class="ly" data-role={s.role} data-mask="lyric" aria-hidden={s.role === 'prev' ? 'true' : undefined}>
			{#each rows[s.i] ?? [] as row, j (j)}
				<span class="row" data-wrap={wrap.includes(`${s.i}:${j}`) ? '' : undefined}
					><span class="base">{row.text}</span><span class="wipe" aria-hidden="true"
						><span class="fill">{row.text}</span></span
					></span
				>
			{/each}
		</p>
	{/each}
</div>

<style>
	/* The lines clip at the card's own edge: the leaving line glides up out of it. */
	/* The card's width, never its words': a grid item's min-width would let a long unsplit row widen the card, and the
	   split would then measure against that. */
	.stack {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
		gap: var(--enc-space-xs);
		overflow: clip;
		--sung-size: var(--enc-font-size-phone-title);
	}
	/* G-35's Bigger lyrics on my phone: the line you're singing at × 1.35. */
	.stack.big {
		--sung-size: calc(var(--enc-font-size-phone-title) * 1.35);
	}
	.ly,
	.probe {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-snug);
		font-stretch: condensed;
	}
	/* A line's height even empty: the gap before a song's first line. It grows from its top start as it glides. */
	.ly {
		display: grid;
		justify-items: start;
		min-height: 1lh;
		transform-origin: 0 0;
		color: var(--enc-color-text-dim);
	}
	.ly[data-role='cur'],
	.probe {
		font-size: var(--sung-size);
	}
	.ly[data-role='cur'] {
		color: var(--enc-color-text-primary);
	}
	/* Out of the flow, just above the card's top: it leaves from the sung place to here, then rests clipped. */
	.ly[data-role='prev'] {
		position: absolute;
		inset-inline: 0;
		bottom: 100%;
	}
	.probe {
		position: absolute;
		top: 0;
		left: 0;
		visibility: hidden;
		white-space: nowrap;
		pointer-events: none;
	}
	/* As wide as its words (as the TV's since #3684): the wipe and its keyframes are in % of the row. It clips its own
	   moving wipe. */
	.row {
		position: relative;
		max-inline-size: 100%;
		white-space: nowrap;
		contain: paint;
	}
	.row[data-wrap] {
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.wipe {
		position: absolute;
		inset: 0;
		overflow: hidden;
		transform: translateX(-100%);
	}
	.fill {
		display: block;
		color: var(--enc-color-accent-primary);
		transform: translateX(100%);
	}
	/* The leaving line rests lit through; the next one has no wipe. */
	.ly[data-role='prev'] .wipe,
	.ly[data-role='prev'] .fill {
		transform: none;
	}
	.ly[data-role='next'] .wipe {
		visibility: hidden;
	}
	/* 320 wide or 130 % text: one line shows (R4A-05). */
	@media (max-width: 22.5em) {
		.ly[data-role='next'] {
			display: none;
		}
	}
	:global(html[data-text='130']) .ly[data-role='next'] {
		display: none;
	}
</style>
