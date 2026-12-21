<!-- G-24 §3.3 row 5: the line being sung and the one after it, the TV's lines (#3694, as the TV's #3684).
  Each word wipes in pink over its own time: a wipe-and-mirror pair on the word's own box, so the fill is in % of the
  word, not of the card's column; it starts at the first word, keeps the words' pace, and a word sung stays lit until
  the line changes. A line change glides the sung line up from the next line's place and size, and the new next line
  fades in with it: transform and opacity only. Under reduced motion neither runs: no glide, and the fill steps with
  the playhead (G-24-AT-11). -->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { LyricLine } from '$lib/party/phone-view';
	import { motion } from '$lib/design/motion';
	import { easings } from '$lib/design/tokens';
	import { fillWords } from './singing';

	/** `--enc-motion-easing-out`, as its string: WAAPI takes no var(). */
	const GLIDE_EASING = easings.out;
	/** As the TV's: how far a word's fill may stray from the playhead before it is set again. */
	const DRIFT_MS = 50;
	const WIPE: Keyframe[] = [{ transform: 'translateX(-100%)' }, { transform: 'none' }];
	const MIRROR: Keyframe[] = [{ transform: 'translateX(100%)' }, { transform: 'none' }];

	interface Props {
		current: LyricLine | null;
		next: LyricLine | null;
		/** The playhead in ms when called. */
		songMs: () => number;
		playing: boolean;
		/** Changes at each read of the clock, so the fill is checked against the playhead. */
		tick: number;
	}
	let { current, next, songMs, playing, tick }: Props = $props();

	const words = $derived(current ? fillWords(current) : []);
	let lineEl = $state<HTMLElement | null>(null);
	let nextEl = $state<HTMLElement | null>(null);

	let pairs: { anim: Animation; startMs: number; endMs: number }[] = [];
	/** Under reduced motion the wipe is motion too: each word's fill is set at each read of the clock, no animation. */
	let steps: { wipe: HTMLElement; lit: HTMLElement; startMs: number; endMs: number }[] = [];
	function sync(force = false): void {
		const ms = songMs();
		for (const s of steps) {
			const f = Math.min(1, Math.max(0, (ms - s.startMs) / Math.max(1, s.endMs - s.startMs)));
			s.wipe.style.transform = `translateX(${(f - 1) * 100}%)`;
			s.lit.style.transform = `translateX(${(1 - f) * 100}%)`;
		}
		for (const p of pairs) {
			const want = ms - p.startMs;
			if (force || Math.abs(Number(p.anim.currentTime ?? 0) - want) > DRIFT_MS) p.anim.currentTime = want;
			// A paused pair past its end must stay there: play() would rewind it to unlit.
			if (playing && p.anim.playState === 'paused' && ms < p.endMs) p.anim.play();
			else if (!playing && p.anim.playState === 'running') p.anim.pause();
		}
	}

	// The fill: made when a line becomes the sung one, set from the playhead, cancelled when it goes. Made in the next
	// frame, not the change's own: the change already lays out the new words and starts the glide, and a new line is
	// unlit at rest (its first word starts with it), so one frame without its pairs shows nothing different. The same
	// line again (a new copy of the lines) is made at once: its words may be lit, and a frame at rest would unlight them.
	let made = '';
	$effect(() => {
		const el = lineEl;
		const ws = words;
		const reduced = motion.reduced;
		if (!el) return;
		const key = ws.map((w) => `${w.startMs}:${w.text}`).join('|');
		const make = () => {
			made = key;
			const boxes = [...el.querySelectorAll<HTMLElement>('.w')];
			if (reduced) {
				steps = boxes.flatMap((w, i) => {
					const word = ws[i];
					const wipe = w.querySelector<HTMLElement>('.wipe');
					const lit = w.querySelector<HTMLElement>('.lit');
					return word && wipe && lit ? [{ wipe, lit, startMs: word.startMs, endMs: word.endMs }] : [];
				});
				return sync(true);
			}
			pairs = boxes.flatMap((w, i) => {
				const word = ws[i];
				if (!word) return [];
				const o = { duration: Math.max(1, word.endMs - word.startMs), fill: 'both' as const };
				const at = { startMs: word.startMs, endMs: word.endMs };
				return [
					{ anim: w.querySelector('.wipe')!.animate(WIPE, o), ...at },
					{ anim: w.querySelector('.lit')!.animate(MIRROR, o), ...at }
				];
			});
			sync(true);
		};
		const raf = key === made ? (make(), 0) : requestAnimationFrame(make);
		return () => {
			cancelAnimationFrame(raf);
			for (const p of pairs) p.anim.cancel();
			for (const s of steps) s.wipe.style.transform = s.lit.style.transform = '';
			pairs = [];
			steps = [];
		};
	});
	$effect(() => {
		void tick;
		void playing;
		untrack(() => sync());
	});

	// The glide: read before the change, while the DOM still draws the old lines and its layout is the last frame's
	// (clean, so the read is free): how far the next line sits below the sung one, and its size against the sung
	// line's. The sung line keeps its place in the card, so after the change nothing is read: a read there would lay
	// out the new words inside the clock's task (38 ms of the frame at 4x CPU). A jump (a seek) has nothing to glide
	// from. On a short screen the next line isn't drawn (its box reads 0, #3718 review): the line rises one line-height
	// into its place and fades in instead.
	let was: { text: string; dy: number; scale: number; fade: boolean } | null = null;
	$effect.pre(() => {
		void current;
		untrack(() => {
			const n = nextEl;
			const l = lineEl;
			if (!n || !l) return void (was = null);
			const style = getComputedStyle(n);
			const size = parseFloat(style.fontSize);
			const text = n.textContent ?? '';
			if (!n.getClientRects().length)
				was = { text, dy: parseFloat(style.lineHeight) || size * 1.2, scale: 1, fade: true };
			else
				was = {
					text,
					dy: n.offsetTop - l.offsetTop,
					scale: size / parseFloat(getComputedStyle(l).fontSize) || 1,
					fade: false
				};
		});
	});
	$effect(() => {
		const line = current;
		untrack(() => {
			const from = was;
			const ms = motion.ms('ui');
			if (!lineEl || !line || !from || from.text !== line.text || !ms) return;
			const { dy, scale: s, fade } = from;
			const opts = { duration: ms, easing: GLIDE_EASING };
			const start = { transform: `translateY(${dy}px) scale(${s})`, ...(fade && { opacity: 0 }) };
			lineEl.animate([start, { transform: 'none', ...(fade && { opacity: 1 }) }], opts);
			nextEl?.animate(
				[
					{ transform: `translateY(${dy}px)`, opacity: 0 },
					{ transform: 'none', opacity: 1 }
				],
				opts
			);
		});
	});
</script>

<p class="line" data-mask="lyric" bind:this={lineEl}>
	{#each words as w, i (i)}<span class="w"
			>{w.text}<span class="wipe" aria-hidden="true"><span class="lit">{w.text}</span></span></span
		>{w.gap}{/each}
</p>
<!-- #5495: the sung line's reading in Latin letters, when the lyrics carry one (tone marks kept, as the TV's). -->
{#if current?.romanization}<p class="roman" data-mask="lyric">{current.romanization}</p>{/if}
{#if next}<p class="next" data-mask="lyric" bind:this={nextEl}>{next.text}</p>{/if}

<style>
	/* The glide grows the line from its top start, as the TV's. */
	.line {
		transform-origin: 0 0;
	}
	.w {
		position: relative;
		display: inline-block;
		max-inline-size: 100%;
	}
	/* Each word's pink fill: the wipe slides in from the left over the word and the mirror holds the words still. At
	   rest (before its first frame) the word is unlit. */
	.wipe {
		position: absolute;
		inset: 0;
		overflow: hidden;
		transform: translateX(-100%);
	}
	.lit {
		display: block;
		color: var(--enc-color-accent-primary);
		transform: translateX(100%);
	}
</style>
