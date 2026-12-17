<!-- G-24 §3.1–3.2 You're up: the singer's moment. The bloom, your chip (and a joined partner's), "You're up, Sam!",
  the song, what's set (key and guide), and one Start that also goes by itself after the room's count. A duet whose
  other phone hasn't answered asks first: Sing it solo, or Move us later, and nothing starts by itself. The ignition
  (bloom, chip, sign, Start) runs once per turn per phone, never on Back, Forward or a reload, and not with reduced
  motion. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '$lib/copy';
	import type { PersonView, SongView } from '$lib/party/types';
	import { IGNITION_CHIP_MS, IGNITION_SIGN_MS, motion } from '$lib/design/motion';
	import { Button } from '$lib/components/ui/button';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import TurnSong from './TurnSong.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import KeyUp from '$lib/components/enc/icons/KeyUp.svelte';
	import { guideName } from './turnState';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import type { GapView } from './breaks';

	interface Props {
		turnId: string;
		singer: PersonView;
		partner: PersonView | null;
		song: SongView;
		keyShift: number;
		guideLevel: number | null;
		/** The turn has a guide preset of its own, not the room's default. */
		guideSet: boolean;
		/** The duet's other phone hasn't answered (§3.2). */
		partnerMissing: boolean;
		/** What the count shows, or null when the room starts nothing by itself. */
		left: number | null;
		/** DL-OWN-22: the song already plays its lead-in; whole seconds to the first sung line. No Start then. */
		leadIn?: number | null;
		/** #5676: the lead-in's Skip intro, in Start's place while it is offered; null otherwise. */
		skipIntro?: GapView | null;
		onskipintro?: (gap: GapView) => void;
		offline: boolean;
		starting: boolean;
		onstart: () => void;
		/** Sing it solo, the lead's alone (#5338): none on the partner's phone, whose plate offers only Move us later. */
		onsolo?: () => void;
		onlater: () => void;
	}
	let {
		turnId,
		singer,
		partner,
		song,
		keyShift,
		guideLevel,
		guideSet,
		partnerMissing,
		left,
		leadIn = null,
		skipIntro = null,
		onskipintro,
		offline,
		starting,
		onstart,
		onsolo,
		onlater
	}: Props = $props();

	// The duet's other singer, from where this phone stands: the one the headline and the plate name.
	const mate = $derived(partner);
	const title = $derived(
		mate ? t.turn.up.titleDuet(singer.firstName, mate.firstName) : t.turn.up.title(singer.firstName)
	);
	const keyName = $derived(t.turn.key.name[Math.max(0, Math.min(8, keyShift + 4))] ?? '');
	const setNow = $derived(
		t.turn.up.setNow(t.turn.key.value(keyShift), keyName, t.turn.guide[guideName(guideLevel)].toLowerCase())
	);
	const count = $derived(leadIn !== null ? t.turn.up.leadIn(leadIn) : left === null ? null : t.turn.up.countdown(left));
	// R5-32: the number counts down on screen; the live region says the sentence once, when the count starts (and
	// again when it starts over after the phone is back), never every tick.
	let said = $state('');
	$effect(() => {
		if (leadIn !== null) said ||= t.turn.up.leadInSr(leadIn);
		else if (left === null || offline) said = '';
		else if (!said) said = t.turn.up.countdownSr(left);
	});

	let heading = $state<HTMLElement | null>(null);
	// §9: the ignition once per turn per phone (sessionStorage), and never under reduced motion. The partner plate has
	// none (R4A-13) and doesn't use it up, so a partner back in time gets You're up with its ignition.
	let ignite = $state(false);
	$effect(() => {
		if (partnerMissing) return;
		const key = `enc-ignited:${turnId}`;
		if (sessionStorage.getItem(key)) return;
		sessionStorage.setItem(key, '1');
		if (!motion.reduced) ignite = true;
	});
	onMount(() => heading?.focus({ preventScroll: true }));
	// §6 (#5136): the partner plate and You're up swap in place (Sing it solo, the partner back), so the h1 takes focus
	// again rather than the page body.
	let plate: boolean | undefined;
	$effect(() => {
		if (plate !== undefined && plate !== partnerMissing) heading?.focus({ preventScroll: true });
		plate = partnerMissing;
	});
</script>

<main
	data-region="turn"
	data-turn-screen={partnerMissing ? 'partner' : 'up'}
	data-screen="G-24"
	aria-label={t.turn.up.label}
	class="up"
>
	<div
		class="ignition"
		data-motion-exception="youre-up"
		class:ignite={ignite}
		style:--chip-delay={`${IGNITION_CHIP_MS}ms`}
		style:--sign-delay={`${IGNITION_SIGN_MS}ms`}
	>
		{#if !partnerMissing}<div class="bloom" data-region="turn-bloom" aria-hidden="true"></div>{/if}
		<div class="bd">
			<ScreenBanner />
			<div class="hero" data-region="turn-hero">
				<div class="chips">
					<SingerChip person={singer} size="lg" />
					<!-- RoT §3.6.2: the partner plate already says they aren't ready, so their chip drops "Away". The partner's
					  chip is the row's size, as the prototype's: the large one is the singer's own. -->
					{#if partner}<SingerChip person={partnerMissing ? { ...partner, away: false } : partner} size="md" />{/if}
				</div>
				<h1 class="sign neon-text" data-t={title} tabindex="-1" bind:this={heading}>{title}</h1>
			</div>

			<!-- R5-34: the partner plate names them, so the card doesn't. -->
			<TurnSong song={song} mate={partnerMissing ? null : mate} />

			{#if partnerMissing && mate}
				<div class="plate" data-region="turn-partner" role="status">
					<Clock aria-hidden="true" />
					<p><b>{t.turn.up.partnerTitle(mate.firstName)}</b></p>
				</div>
			{:else if keyShift !== 0 || guideSet}
				<!-- #5195: only what the singer changed; the room's own key and guide go without saying. -->
				<p class="setnow" data-region="turn-setnow"><KeyUp aria-hidden="true" />{setNow}</p>
			{/if}

			<div class="go" data-region="turn-actions">
				{#if partnerMissing}
					{#if onsolo}<Button variant="primary" size="action" block offline={offline} onclick={onsolo}
							><Mic aria-hidden="true" />{t.turn.singSolo}</Button
						>{/if}
					<Button variant="quiet" size="action" block offline={offline} onclick={onlater}>{t.turn.up.moveLater}</Button>
				{:else if leadIn !== null && count}
					<!-- DL-OWN-22: the song is already playing, so there is nothing to start; the count is to the first line. -->
					<p class="reason" data-region="turn-leadin" aria-hidden="true">
						{count[0]}<b data-mask="count">{count[1]}</b>
					</p>
					<p class="vh" aria-live="polite">{said}</p>
					{#if skipIntro && onskipintro}
						{@const gap = skipIntro}
						<Button variant="secondary" size="action" block offline={offline} onclick={() => onskipintro(gap)}
							><Skip aria-hidden="true" />{t.turn.gap.skip.intro}</Button
						>
					{/if}
				{:else}
					<!-- eslint-disable encore-c8/enc-button-props -- off only while its own Start is on its way (the spinner); offline's why is P3's tap -->
					<Button
						class="start"
						variant="primary"
						size="tall"
						block
						loading={starting}
						loadingLabel={t.turn.up.start}
						disabled={starting}
						offline={offline}
						onclick={onstart}><Mic aria-hidden="true" />{offline ? t.turn.up.waitingConn : t.turn.up.start}</Button
					>
					<!-- eslint-enable encore-c8/enc-button-props -->
					{#if count && !offline}
						<p class="reason" aria-hidden="true">{count[0]}<b data-mask="count">{count[1]}</b>{count[2]}</p>
					{/if}
					<p class="vh" aria-live="polite">{said}</p>
				{/if}
			</div>
		</div>
	</div>
</main>

<style>
	.up {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
		/* Its width in its own text size, for the actions below (#5805). */
		container: screen / inline-size;
	}
	.ignition {
		position: relative;
		display: flex;
		width: 100%;
	}
	/* §3.1 row 0: the bloom behind everything. */
	.bloom {
		position: absolute;
		inset: 0;
		z-index: 0;
		pointer-events: none;
		/* The prototype's `.yu .bloom`: wider than tall, so it lights the sign's row and not the whole page. */
		background: radial-gradient(80% 50% at 50% 22%, var(--enc-color-accent-bloom), transparent 70%);
	}
	.bd {
		position: relative;
		z-index: 1;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		width: 100%;
		padding: var(--enc-space-base) var(--enc-space-base) 0;
	}
	@media (min-width: 37.5em) {
		.bd {
			/* The prototype's moment column is 1.3 phones of content, with the inset outside it. */
			max-width: calc(var(--enc-size-phone) * 1.3 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	/* The prototype's chip row and sign are rows of `.bd`, so `lg` apart, as every row below them. */
	.hero {
		display: grid;
		gap: var(--enc-space-lg);
		justify-items: start;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.sign {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-sign);
		/* The prototype's `.yu .sign`: tighter than the heading scale's, and the display tracking. */
		line-height: 0.95;
		letter-spacing: var(--enc-font-tracking-display);
		overflow-wrap: anywhere;
		/* Cream letters over a blurred pink copy of the words, as the prototype's neon sign (and Failed's). */
		color: var(--enc-color-text-primary);
		--enc-glow-color: var(--enc-color-accent-primary);
		outline: none;
	}
	/* The glow is a copy of the words, so screen readers skip it. */
	.sign::before {
		content: attr(data-t) / '';
	}
	/* §3.1: 320 wide or 130 % text, the sign steps down one size. Below 360, so a 360 phone keeps it. */
	@media (width < 22.5em) {
		.sign {
			font-size: var(--enc-font-size-phone-heading);
		}
	}
	:global(html[data-text='130']) .sign {
		font-size: var(--enc-font-size-phone-heading);
	}
	.setnow {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.setnow :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.plate {
		display: flex;
		gap: var(--enc-space-sm);
		align-items: flex-start;
		padding: var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
	}
	.plate :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-warn-fg);
	}
	.plate p {
		margin: 0;
	}
	/* §3.1 row 6: the actions, pinned at the bottom with a fade into the phase's background. */
	.go {
		position: sticky;
		bottom: 0;
		margin-top: auto;
		display: grid;
		/* The column's width, not the buttons' longest word: an auto column pushed the page sideways at 200 % (#5221). */
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-sm);
		padding: var(--enc-space-lg) 0 var(--enc-space-xl);
		background: linear-gradient(transparent, var(--enc-phase-bg, var(--enc-color-surface-base)) var(--enc-space-lg));
		container-type: inline-size;
	}
	/* #5805: at 200 % text the actions follow the song instead, so they never cover it (as On deck's, #5402). */
	@container screen (width < 12em) {
		.go {
			position: static;
		}
	}
	/* Offline, Start reads "Waiting for the connection…" at the title size: at 200 % on 320 "connection…" was wider
	   than the pill. Its padding and size step down to the column there; up to 130 % both stay the C8 ones (#5221). */
	.go :global(.start) {
		padding-inline: min(var(--enc-space-xl), 11cqi);
		font-size: min(var(--enc-font-size-phone-title), 13cqi);
	}
	.reason {
		margin: 0;
		text-align: center;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.reason b {
		color: var(--enc-color-text-primary);
		font-variant-numeric: tabular-nums;
	}
	/* Wide, the column is centred; the actions' own bottom padding ends it, as the prototype's sticky `.go` does. */
	@media (min-width: 64em) {
		.bd {
			margin-block: auto;
		}
		.go {
			margin-top: 0;
		}
	}

	/* §9 ignition: the bloom opens, the chip rises, the sign flickers on, then Start rises. Once per turn (the page
	   sets `ignite`), under the one `youre-up` motion exception (DS-21). Reduced motion never sets it. */
	.ignite .bloom {
		animation: bloom var(--enc-motion-duration-bloom) var(--enc-motion-easing-out) both;
	}
	.ignite .chips {
		animation: rise var(--enc-motion-duration-ui) var(--enc-motion-easing-out) var(--chip-delay) both;
	}
	.ignite .sign {
		animation: flicker var(--enc-motion-duration-flicker) steps(1) var(--sign-delay) both;
	}
	.ignite .go {
		animation: rise var(--enc-motion-duration-ui) var(--enc-motion-easing-out) var(--enc-motion-duration-flicker) both;
	}
	@media (min-width: 64em) {
		.ignite .go {
			animation: none;
		}
	}
	@keyframes bloom {
		from {
			clip-path: circle(0 at 50% 22%);
		}
		to {
			clip-path: circle(150% at 50% 22%);
		}
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(var(--enc-space-base));
		}
	}
	@keyframes flicker {
		0%,
		12%,
		30% {
			opacity: 0.15;
		}
		8%,
		22%,
		40%,
		100% {
			opacity: 1;
		}
	}
</style>
