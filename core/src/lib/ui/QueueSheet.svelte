<script lang="ts">
	/* THE QUEUE SHEET (#1475, #1558): what is playing, then the Queue, over the page and the dock's card. It opens on a
	   tap on the card's now-line or a swipe up on the card, and closes on a swipe down from its own grabber, Back,
	   Escape, or a tap on the scrim. A lazy chunk: no phone tab pays for it until it opens.
	   The head is compact, Pause and Skip for everyone; on deck it sits under your card, and on your song it is gone. */
	import { setContext, untrack, type Snippet } from 'svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { formatClock, formatRemaining, progressFraction } from '$lib/clock';
	import { swipe } from '$lib/ui/swipe';

	let {
		title,
		singerName,
		singerColor,
		elapsedSec,
		durationSec,
		isPlaying,
		onseek,
		own = false,
		onDeck = false,
		ontoggle,
		onskip,
		onclose,
		children
	}: {
		title: string | null;
		singerName: string | null;
		singerColor: string | null;
		elapsedSec: number;
		durationSec: number;
		isPlaying: boolean;
		/** The host's seek, in seconds. Absent for a guest, whose bar is read-only. */
		onseek?: (sec: number) => void;
		/** The song is this phone's, and the Queue below shows your card with its transport: no head. */
		own?: boolean;
		/** You are next: the Queue draws your card first and this head under it. */
		onDeck?: boolean;
		ontoggle: () => void;
		onskip: () => void;
		onclose: () => void;
		/** The Queue itself, or nothing on /queue, where the page already is the Queue. */
		children?: Snippet;
	} = $props();

	// While the thumb is down the bar is the host's, not the ticker's: the next second's write would snap it back.
	let dragSec = $state<number | null>(null);
	const shownSec = $derived(dragSec ?? Math.min(elapsedSec, durationSec));
	const fraction = $derived(progressFraction(shownSec, durationSec));

	// The handoff (#1558): the head gives way to your card, and the Queue eases up from the head's height (CSS).
	const showHead = $derived(!!title && !(own && children && !onseek));
	const under = $derived(showHead && onDeck && !!children);
	let headH = $state(0);
	let settleFrom = $state(0);
	let hadTop = untrack(() => showHead && !under);
	$effect.pre(() => {
		if (hadTop && !showHead) settleFrom = headH;
		hadTop = showHead && !under;
	});
	// On deck → up, the head under your card folds away while the card grows its keys; Reduce Motion drops it at once.
	let folding = $state(false);
	let foldH = $state(0);
	// What folds away is the song that ended, not yours that just started.
	let was = $state(untrack(() => ({ title, singerName, singerColor })));
	const np = $derived(folding ? was : { title, singerName, singerColor });
	let wasUnder = untrack(() => under);
	$effect.pre(() => {
		if (under) was = { title, singerName, singerColor };
		if (wasUnder && !under && !showHead) {
			foldH = headH;
			folding = !matchMedia('(prefers-reduced-motion: reduce)').matches;
		}
		wasUnder = under;
	});
	setContext('sheet-now', () => (under || folding ? nowUnder : null));
	// The last Skip takes the head and its keys away, and focus with them: it goes to the dock's now-line, not <body>.
	$effect(() => {
		if (!title && document.activeElement === document.body) document.querySelector<HTMLElement>('.dock .meta')?.focus();
	});
	$effect(() => {
		const esc = (e: KeyboardEvent) => e.key === 'Escape' && onclose();
		document.addEventListener('keydown', esc);
		return () => document.removeEventListener('keydown', esc);
	});
	// A modal: Tab and Shift+Tab wrap at the sheet's ends rather than reach the page under the scrim.
	function trapTab(e: KeyboardEvent) {
		if (e.key !== 'Tab' || !sheet) return;
		const keys = [
			...sheet.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')
		].filter(
			(el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length > 0
		);
		const at = document.activeElement;
		const edge = e.shiftKey ? keys[0] : keys.at(-1);
		if (!keys.length || at === edge || at === sheet || !keys.includes(at as HTMLElement)) {
			e.preventDefault();
			(e.shiftKey ? keys.at(-1) : keys[0])?.focus();
		}
	}
	// Focus goes into the sheet as it opens, and back to the now-line that opened it as it closes (#1558).
	let sheet = $state<HTMLElement>();
	$effect(() => {
		sheet?.focus();
		return () => {
			const at = document.activeElement;
			if (!at || at === document.body || sheet?.contains(at))
				document.querySelector<HTMLElement>('.dock .meta')?.focus();
		};
	});
</script>

<button class="scrim" aria-label="Close the queue" tabindex="-1" onclick={onclose}></button>
<div
	class="qsheet"
	id="queue-sheet"
	role="dialog"
	aria-modal="true"
	aria-label="Queue"
	tabindex="-1"
	bind:this={sheet}
	onkeydown={trapTab}
>
	<button class="grab" aria-label="Close the queue" use:swipe={{ down: onclose }} onclick={onclose}></button>
	{#if showHead && !under}
		<div class="head" bind:offsetHeight={headH}>{@render head()}</div>
	{/if}
	<!-- Its own animationend only: the Queue's holds below run animations of their own, which bubble here. -->
	<div
		class="body"
		class:settle={settleFrom > 0}
		style:--settle-from={settleFrom ? `${settleFrom}px` : undefined}
		onanimationend={(e) => e.target === e.currentTarget && (settleFrom = 0)}
	>
		{@render children?.()}
	</div>
</div>

{#snippet nowUnder()}
	<div
		class="head under"
		class:fold={folding}
		style:--fold-h={folding ? `${foldH}px` : undefined}
		inert={folding}
		bind:offsetHeight={headH}
		onanimationend={(e) => e.target === e.currentTarget && (folding = false)}
	>
		{#if np.title}{@render head()}{/if}
	</div>
{/snippet}

{#snippet head()}
	<div class="np">
		<div class="np-text">
			<p class="h-title">{np.title}</p>
			<p class="h-who">
				<span class="mic" style:color={np.singerColor ?? 'var(--accent)'}><Icon name="mic" /></span>{np.singerName}
			</p>
		</div>
		<div class="now-tp" role="group" aria-label="Playback">
			<!-- `primary` names the play key for its readers (SEL.npPlayPause); the compact head draws both keys alike. -->
			<button class="tp-btn primary" onclick={ontoggle} aria-label={isPlaying ? 'Pause' : 'Play'}>
				<Icon name={isPlaying ? 'pause' : 'play'} />
			</button>
			<button class="tp-btn" onclick={onskip} aria-label="Skip"><Icon name="next" /></button>
		</div>
	</div>
	{#if onseek && durationSec > 0}
		<input
			class="seek"
			type="range"
			min="0"
			max={Math.floor(durationSec)}
			step="1"
			value={Math.floor(shownSec)}
			aria-label="Seek"
			style:--at="{(fraction ?? 0) * 100}%"
			oninput={(e) => (dragSec = +e.currentTarget.value)}
			onchange={(e) => {
				onseek(+e.currentTarget.value);
				dragSec = null;
			}}
		/>
	{:else}
		<div class="bar" aria-hidden="true"><i style:transform="scaleX({fraction ?? 0})"></i></div>
	{/if}
	{#if durationSec > 0}
		<p class="clock">
			<span class="elapsed">{formatClock(shownSec)}</span>
			<span class="remain">{formatRemaining(shownSec, durationSec)}</span>
		</p>
	{/if}
{/snippet}

<style>
	/* IT RISES FROM THE CARD (#1558), and only with motion allowed: under Reduce Motion it is simply there. */
	@media (prefers-reduced-motion: no-preference) {
		.qsheet {
			animation: rise var(--motion-base) var(--ease-out);
		}
		.scrim {
			animation: fade var(--motion-base) linear;
		}
		.body.settle {
			animation: settle var(--motion-slow) var(--ease-out);
		}
		.under.fold {
			overflow: hidden;
			animation: fold var(--motion-slow) var(--ease-out) forwards;
		}
	}
	@keyframes fold {
		from {
			height: var(--fold-h);
		}
		to {
			height: 0;
			padding-block: 0;
			opacity: 0;
		}
	}
	@keyframes settle {
		from {
			transform: translateY(var(--settle-from));
		}
	}
	@keyframes rise {
		from {
			transform: translateY(100%);
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
	.scrim {
		position: fixed;
		inset: 0;
		z-index: calc(var(--z-dock) - 1);
		border: 0;
		padding: 0;
		background: var(--scrim-strong);
	}
	/* From near the top to the screen's bottom edge, over the dock's card it opened from (#1558). */
	.qsheet {
		position: fixed;
		inset-inline: 0;
		top: calc(var(--space-5xl) * 3);
		bottom: 0;
		padding-bottom: env(safe-area-inset-bottom);
		z-index: calc(var(--z-dock) + 1);
		display: flex;
		flex-direction: column;
		max-width: var(--max-w);
		margin-inline: auto;
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		background: var(--card2);
		color: var(--ink);
	}
	/* It takes focus as it opens; the panel itself wears no ring, its keys do. */
	.qsheet:focus {
		outline: none;
	}
	.grab {
		flex: none;
		align-self: center;
		width: calc(var(--tap) * 2);
		height: var(--tap);
		border: 0;
		padding: 0;
		background: none;
		touch-action: none;
	}
	.grab::before {
		content: '';
		display: block;
		width: var(--tap);
		height: var(--space-2xs);
		margin: 0 auto;
		border-radius: var(--radius-pill);
		background: var(--role-rule);
	}
	.head {
		display: grid;
		gap: var(--space-sm);
		padding: var(--space-sm) var(--space-lg) var(--space-md);
	}
	/* Under your card (B2), inside the Queue's own gutter. */
	.under {
		padding-inline: 0;
	}
	.head p {
		margin: 0;
	}
	/* The title and who, then Pause and Skip at the end of the same row. */
	.np {
		display: flex;
		align-items: center;
		gap: var(--space-md);
	}
	.np-text {
		flex: 1;
		min-width: 0;
	}
	/* NOW PLAYING, at a glance: a size and weight step over the Queue's rows, no new words. */
	.h-title {
		font-weight: 800;
		font-size: var(--ph-text-xl);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.h-who {
		display: flex;
		align-items: center;
		gap: var(--space-xs);
		font-size: var(--ph-text-sm);
		color: var(--ink-dim);
	}
	.mic {
		display: inline-flex;
	}
	.bar {
		height: var(--space-2xs);
		border-radius: var(--radius-pill);
		background: var(--track-bg);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		transform-origin: left center;
		background: var(--grad);
	}
	.clock {
		display: flex;
		justify-content: space-between;
		font-size: var(--ph-text-xs);
		color: var(--ink-dim);
		font-variant-numeric: tabular-nums;
	}
	.now-tp {
		display: flex;
		gap: var(--space-sm);
	}
	.tp-btn {
		width: var(--tap);
		height: var(--tap);
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		border-radius: var(--radius-pill);
		background: var(--bg);
		color: var(--ink);
	}
	/* The Queue page, in a column of its own: its header is the app's, and the dock it reserves for is below. */
	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		/* `.app-shell`'s gutter, which the Queue page draws inside on its own tab. */
		padding-inline: var(--space-2xl);
		border-top: 1px solid var(--role-rule);
	}
	.body :global(.page-header) {
		display: none;
	}
	/* The read-only bar with a thumb: the same track, filled to the thumb by `--at`, a 44 px row to grab. */
	.seek {
		appearance: none;
		width: 100%;
		min-height: var(--tap);
		margin: 0;
		background: none;
	}
	.seek::-webkit-slider-runnable-track {
		height: var(--space-2xs);
		border-radius: var(--radius-pill);
		background: linear-gradient(var(--role-accent), var(--role-accent)) 0 / var(--at) 100% no-repeat var(--track-bg);
	}
	.seek::-moz-range-track {
		height: var(--space-2xs);
		border-radius: var(--radius-pill);
		background: linear-gradient(var(--role-accent), var(--role-accent)) 0 / var(--at) 100% no-repeat var(--track-bg);
	}
	.seek::-webkit-slider-thumb {
		appearance: none;
		width: var(--space-lg);
		height: var(--space-lg);
		margin-top: calc((var(--space-2xs) - var(--space-lg)) / 2);
		border-radius: var(--radius-pill);
		background: var(--ink);
	}
	.seek::-moz-range-thumb {
		width: var(--space-lg);
		height: var(--space-lg);
		border: 0;
		border-radius: var(--radius-pill);
		background: var(--ink);
	}
</style>
