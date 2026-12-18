<!-- G-22 Waiting: "You're 3rd, about 12 min." Your song, your place in big neon, the first time on this phone a coach
  mark that says we'll buzz you (R5-28), the songs before yours (the one on stage first), Add another song and Wait
  a turn (the singer's; none on a duet partner's phone, #5339). Out of the line (your
  songs kept) it offers Get back in line; with no turn left, Find a song. Nothing here moves by itself: On deck and
  You're up are other states of `/turn`. -->
<script module lang="ts">
	import type { PersonView } from '$lib/party/types';

	/** One "Before you" row: `place` null is the song on stage. */
	export interface BeforeRow {
		id: string;
		place: number | null;
		title: string;
		singer: PersonView;
		partner: PersonView | null;
		mine: boolean;
	}
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { ord } from '$lib/copy/format';
	import type { SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { device } from '$lib/client/device.svelte';
	import { tick } from 'svelte';
	import BeforeYouRow from './BeforeYouRow.svelte';
	import { fitRows } from './fit-rows';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface Props {
		/** `out`: every song of yours stepped out of the line (kept); `none`: no turn of yours left. */
		mode: 'waiting' | 'out' | 'none';
		song: SongView | null;
		mate: PersonView | null;
		place: number | null;
		etaMin: number | null;
		rows: BeforeRow[];
		offline: boolean;
		pending: boolean;
		onfind: () => void;
		/** Wait a turn; absent on a duet partner's phone. */
		onlater?: () => void;
		onstepin: () => void;
	}
	let { mode, song, mate, place, etaMin, rows, offline, pending, onfind, onlater, onstepin }: Props = $props();

	const suffix = $derived(place === null ? '' : ord(place).slice(String(place).length));
	const eta = $derived(etaMin === null ? null : t.turn.waiting.eta(etaMin));

	// §6: focus goes to the place line (or the empty state's heading) on arrival and on each change between them.
	let heading = $state<HTMLElement | null>(null);
	$effect(() => heading?.focus({ preventScroll: true }));

	// R5-28: the coach mark shows once per phone. Got it, Escape or leaving the screen puts it away for good.
	const coach = $derived(mode === 'waiting' && !device.seenHints.has('wait-coach'));
	const seeCoach = () => device.seeHint('wait-coach');
	$effect(() => {
		if (coach) return seeCoach;
	});

	// DL-BLD-81 packed: whole rows only above the pinned actions, then "+{n} more before you"; no row runs under them.
	let list = $state<HTMLOListElement | null>(null);
	let go = $state<HTMLElement | null>(null);
	let moreLine = $state<HTMLElement | null>(null);
	// The "+{n} more" line's real height with its margin, once drawn (#4452); until then a tap-min, more than it takes.
	let moreRoom: number | null = null;
	let shown = $state(Infinity);
	const visible = $derived(rows.slice(0, shown));
	async function fit(): Promise<void> {
		shown = Infinity;
		await tick();
		if (!list || !go || getComputedStyle(go).position !== 'sticky') return;
		const css = getComputedStyle(go);
		// In page coordinates: where each row ends, and the lowest a row may end above the pinned actions.
		const top = -scrollY;
		const gap = parseFloat(getComputedStyle(go.parentElement!).rowGap);
		const end = innerHeight - parseFloat(css.bottom) - go.offsetHeight - gap;
		const more =
			moreRoom ?? parseFloat(css.getPropertyValue('--enc-size-tap-min')) + parseFloat(getComputedStyle(list).rowGap);
		const bottoms = [...list.children].map((li) => li.getBoundingClientRect().bottom - top);
		shown = fitRows(bottoms, end, more);
		await tick();
		if (!moreLine) return;
		// Drawn at its real height: fit again with that, once, when it differs (the first fit, or a new text size).
		const room = moreLine.offsetHeight + parseFloat(getComputedStyle(moreLine).marginTop);
		if (room !== moreRoom) {
			moreRoom = room;
			void fit();
		}
	}
	$effect(() => {
		void [rows, coach, list, go];
		void fit();
	});
	// Refit when the root's `data-text` changes with the page open: Bigger text and the gallery's switch both set it.
	$effect(() => {
		const watch = new MutationObserver(() => void fit());
		watch.observe(document.documentElement, { attributeFilter: ['data-text'] });
		return () => watch.disconnect();
	});
</script>

<svelte:window onkeydown={(e) => coach && e.key === 'Escape' && seeCoach()} onresize={() => void fit()} />

<main data-region="turn" data-turn-screen="waiting" data-screen="G-22" aria-label={t.turn.waiting.label}>
	<div class="bd" data-scroll="wait">
		<ScreenBanner />
		{#if mode === 'waiting' && song && place !== null}
			<div class="place" data-region="turn-place">
				<p class="song">
					{t.turn.waiting.yourSong}<b data-song-meta>{song.title}</b>{#if mate}{t.turn.waiting.with(
							mate.firstName
						)}{/if}
				</p>
				<h1 class="num neon-text" data-t={String(place)} tabindex="-1" bind:this={heading}>
					{place}<sup>{suffix}</sup>
				</h1>
				<p class="lead">
					{t.turn.waiting.inLine}{#if eta}{eta[0]}<b>{eta[1]}</b>{eta[2]}{/if}
				</p>
			</div>
			{#if coach}
				<!-- No status role: it is drawn with the screen, so a region would not be announced, and it holds a control. -->
				<div class="coach" data-region="turn-coach">
					<span>{t.turn.waiting.coach}</span>
					<button class="lnk" type="button" onclick={seeCoach}>{t.turn.waiting.coachOk}</button>
				</div>
			{/if}

			<section class="before" data-region="turn-before" aria-labelledby="before-h">
				<div class="lbl">
					<h3 id="before-h">{t.turn.waiting.beforeYou}</h3>
					<a class="lnk" href={resolve('/line')}>{t.toast.seeLine}</a>
				</div>
				<ol bind:this={list}>
					{#each visible as row (row.id)}
						<li><BeforeYouRow {...row} /></li>
					{/each}
				</ol>
				<!-- Plain text after the list, so the list counts songs only; See the whole line above is the way there. -->
				{#if visible.length < rows.length}
					<p class="more" bind:this={moreLine}>{t.turn.waiting.more(rows.length - visible.length)}</p>
				{/if}
			</section>

			<div class="go" data-region="turn-actions" bind:this={go}>
				<Button variant="secondary" size="action" block onclick={onfind}
					><Browse aria-hidden="true" />{t.line.addAnother}</Button
				>
				{#if onlater}<Button variant="quiet" size="mini" block loading={pending} offline={offline} onclick={onlater}
						>{t.line.menuLater}</Button
					>{/if}
			</div>
		{:else}
			<div class="top">
				<Button variant="quiet" size="tap" aria-label={t.browse.back} onclick={onfind}
					><Back aria-hidden="true" /></Button
				>
				<h1 tabindex="-1" bind:this={heading}>{t.turn.waiting.label}</h1>
			</div>
			<div class="empty" data-region="turn-empty">
				{#if mode === 'out'}
					<p><b>{t.turn.outTitle}</b></p>
					<p>{t.line.outKept}</p>
					<span
						><Button variant="primary" size="action" offline={offline} onclick={onstepin}>{t.turn.getBackIn}</Button
						></span
					>
				{:else}
					<p><b>{t.turn.waiting.noneTitle}</b></p>
					<span><Button variant="primary" size="action" onclick={onfind}>{t.line.findSong}</Button></span>
				{/if}
			</div>
		{/if}
	</div>
</main>

<style>
	main {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
		/* Its width in its own text size, for the actions below (#5805). */
		container: screen / inline-size;
	}
	.bd {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		width: 100%;
		/* The Now bar /turn docks under this screen (G-22 §3 row 5) publishes its height. */
		padding: var(--enc-space-xs) var(--enc-space-base) calc(var(--enc-space-xl) + var(--dock-h, 0rem));
	}
	/* The prototype's content column: two phones wide, centred on a tablet with at least `xl` either side; wide, it
	   starts at the content's lead and the rest of the row is the inset on the right. */
	@media (min-width: 37.5em) {
		.bd {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 2) / 2);
		}
	}
	@media (min-width: 64em) {
		.bd {
			--lead: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			padding-left: var(--lead);
			padding-right: max(var(--enc-space-xl), 100% - var(--lead) - var(--enc-size-phone) * 2);
		}
	}
	/* §3 row 2: the song, the place in neon, the lead and the buzz line, centred. */
	.place {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-base) 0 var(--enc-space-xs);
		text-align: center;
	}
	.place p {
		max-width: 32ch;
		margin: 0;
	}
	.song {
		color: var(--enc-color-text-secondary);
	}
	.song b {
		color: var(--enc-color-text-primary);
	}
	.num {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: calc(var(--enc-font-size-phone-sign) * 1.7);
		line-height: 0.9;
		/* The prototype's `.place .n3`: condensed, with the display tracking. */
		font-stretch: condensed;
		letter-spacing: var(--enc-font-tracking-display);
		font-variant-numeric: tabular-nums;
		--enc-glow-color: var(--enc-color-accent-add);
		outline: none;
	}
	/* The prototype's `.n3 sup`. Preflight's `sup { top: -0.5em }` lifted "rd" a further quarter numeral, into the song
	   line above; the prototype has no preflight, so `top: 0` takes it back (#3731). */
	.num sup {
		top: 0;
		font-size: 0.5em;
		vertical-align: top;
		line-height: 1;
	}
	/* §9: the number's neon breathes with the phase's hum, as opacity only; steady with reduced motion. */
	.num::before {
		content: attr(data-t) / '';
		animation: wait-hum var(--enc-phase-hum, var(--enc-motion-duration-hum)) var(--enc-motion-easing-hum) infinite
			alternate;
	}
	@keyframes wait-hum {
		to {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.num::before {
			animation: none;
		}
	}
	:global(html[data-motion='reduce']) .num::before {
		animation: none;
	}
	/* 320 wide or 130 % text: the number steps down to the sign size. Below 360, so a 360 phone keeps it. */
	@media (width < 22.5em) {
		.num {
			font-size: var(--enc-font-size-phone-sign);
		}
	}
	:global(html[data-text='130']) .num {
		font-size: var(--enc-font-size-phone-sign);
	}
	.lead {
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-semibold);
	}
	.lead b {
		font-variant-numeric: tabular-nums;
	}
	/* The prototype's `.hint` (Discover's coach style): a dashed box, Got it at the end. Its bell is not in the icon
	   sprite (DS-20: one icon per sprite symbol), so the prototype draws an empty box there and the app draws none. */
	.coach {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-border-strong);
		border-radius: var(--enc-radius-sm);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.coach span {
		flex: 1;
	}
	/* Got it keeps the tap-min target both ways (#4142: the word alone is 40 wide), its overhang taken back so the box is
	   one line tall, as the prototype's. */
	.coach .lnk {
		justify-content: center;
		min-inline-size: var(--enc-size-tap-min);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
	}
	/* The prototype's `.lbl`: the heading at title size, its link on the baseline, `sm` above the list. */
	.lbl {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		margin-bottom: var(--enc-space-sm);
	}
	.lbl h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
	.lnk {
		display: inline-flex;
		align-items: center;
		min-height: var(--enc-size-tap-min);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	/* "+{n} more": quiet text, not a control, so its own line's height (the room `fit` keeps for it); the list's gap above. */
	.more {
		margin: var(--enc-space-2xs) 0 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.before ol {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* Pinned to the bottom of the scroll, above the Now bar, so the actions stay in view however long the list is
	   (AT-01). */
	.go {
		display: grid;
		gap: var(--enc-space-sm);
		margin-top: auto;
		position: sticky;
		bottom: var(--dock-h, 0rem);
		/* The prototype's `.go`: `xs` over the actions, which the list fades under once it scrolls. */
		padding-top: var(--enc-space-xs);
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg) var(--enc-space-xs));
	}
	/* #5805: at 200 % text the actions follow the list instead, so with the Now bar they never cover the screen (as
	   On deck's, #5402). */
	@container screen (width < 12em) {
		.go {
			position: static;
		}
	}
	@media (min-width: 64em) {
		.bd {
			margin-inline: 0;
		}
		/* The prototype's R2-08 natural widths: each action as wide as its words, up to a phone, at the left edge. */
		.go {
			position: static;
			background: none;
			justify-items: start;
		}
		.go > :global(*) {
			width: auto;
			max-width: var(--enc-size-phone);
		}
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.top h1 {
		margin: 0;
		font-size: var(--enc-font-size-phone-heading);
		outline: none;
	}
	.empty {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
	.empty p {
		margin: 0;
	}
	.empty b {
		color: var(--enc-color-text-primary);
	}
</style>
