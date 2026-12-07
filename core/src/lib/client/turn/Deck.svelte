<!-- G-23 On deck: "You're next, about 3 min." The warm-up card: who sings before you, your song, the key and the guide
  voice set here so You're up is one tap, then I'm ready. An open duet nobody claimed asks Sing it solo or Wait a turn;
  a song still being made says so. "You're next" flickers on once per turn (the flicker-on exception), never with
  reduced motion. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { motion } from '$lib/design/motion';
	import type { PersonView, SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import KeyUp from '$lib/components/enc/icons/KeyUp.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import KeyStepper from './KeyStepper.svelte';
	import GuideSwitch from './GuideSwitch.svelte';
	import TurnSong from './TurnSong.svelte';
	import { guideName } from './turnState';
	import { GUIDE_LEVEL } from './deck';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface Props {
		turnId: string;
		me: PersonView;
		/** A joined duet's other singer. */
		mate: PersonView | null;
		song: SongView;
		when: string;
		keyShift: number;
		guideLevel: number | null;
		ready: boolean;
		/** Who the ready tag waits for (the lead on stage), or null for the TV. */
		waitingFor: string | null;
		/** An open duet nobody has claimed yet. */
		open: boolean;
		preparing: boolean;
		offline: boolean;
		readyPending: boolean;
		onkey: (keyShift: number) => void;
		onguide: (level: number) => void;
		onready: (ready: boolean) => void;
		onlater: () => void;
		onsolo: () => void;
		onleave: () => void;
		onswap: () => void;
	}
	let {
		turnId,
		me,
		mate,
		song,
		when,
		keyShift,
		guideLevel,
		ready,
		waitingFor,
		open,
		preparing,
		offline,
		readyPending,
		onkey,
		onguide,
		onready,
		onlater,
		onsolo,
		onleave,
		onswap
	}: Props = $props();

	const guideId = $props.id();
	// AR-23: offline every control waits. The footer's main button says why (its disabledReason); every other control
	// points at that sentence, read once it's drawn, so it is said once (the #2740 review, as G-15).
	const why = $derived(offline ? t.state.conn.wait : undefined);
	let actBtn = $state<HTMLElement | null>(null);
	let off = $state<string | undefined>();
	$effect(() => {
		const away = offline;
		void actBtn;
		void tick().then(() => (off = away ? (actBtn?.getAttribute('aria-describedby') ?? undefined) : undefined));
	});

	// §9: "You're next" flickers on once per turn per phone (sessionStorage), never under reduced motion.
	let lit = $state(false);
	$effect(() => {
		const key = `enc-deck-lit:${turnId}`;
		if (sessionStorage.getItem(key)) return;
		sessionStorage.setItem(key, '1');
		if (!motion.reduced) lit = true;
	});
	// §6: focus on the sign on arrival and on the change from Waiting in place.
	let heading = $state<HTMLElement | null>(null);
	$effect(() => heading?.focus({ preventScroll: true }));
</script>

<!-- `data-ui="enc"` is the shell's, one root for the page (AR-09). -->
<main data-region="turn" data-turn-screen="deck" data-screen="G-23" aria-label={t.turn.deck.label}>
	<div class="bd" data-scroll="wait">
		<ScreenBanner />
		<div class="deck" data-region="turn-deck">
			<p class="eyebrow">{t.turn.deck.eyebrow}</p>
			<div data-motion-exception="flicker-on">
				<h1 class="sign neon-text" class:lit={lit} data-t={t.turn.deck.title} tabindex="-1" bind:this={heading}>
					{t.turn.deck.title}
				</h1>
			</div>
			<p class="when">{when}</p>

			<TurnSong song={song} />

			{#if mate}
				<div class="together" data-region="turn-duet">
					<SingerChip person={me} size="md" />
					<span aria-hidden="true">+</span>
					<SingerChip person={mate} size="md" />
					<span class="small">{t.turn.deck.together}</span>
				</div>
			{/if}
			{#if open}
				<div class="plate" role="status" data-region="turn-open">
					<Duet aria-hidden="true" />
					<p><b>{t.turn.deck.noPartner}</b>{t.turn.deck.noPartnerBody}</p>
				</div>
			{/if}
			{#if preparing}
				<div class="plate" role="status" data-region="turn-prep">
					<Alert aria-hidden="true" />
					<div class="prep">
						<p><b>{t.turn.deck.prepTitle}</b></p>
						<div class="textrow">
							<button class="lnk" type="button" disabled={offline} aria-describedby={off} onclick={onswap}
								>{t.turn.deck.prepSingOther}</button
							>
							<button class="lnk" type="button" disabled={offline} aria-describedby={off} onclick={onlater}
								>{t.turn.deck.prepGoAfter}</button
							>
						</div>
					</div>
				</div>
			{/if}

			<div class="ctls">
				<div class="ctl">
					<!-- The prototype's control labels: key-up for Key, the guide wave for Guide voice. -->
					<p class="ctlab"><KeyUp aria-hidden="true" />{t.turn.sound.key}</p>
					<KeyStepper value={keyShift} min={-4} max={4} onchange={onkey} disabled={offline} aria-describedby={off} />
				</div>
				<div class="ctl">
					<p class="ctlab" id={guideId}><Guide aria-hidden="true" />{t.turn.sound.guide}</p>
					<GuideSwitch
						value={guideName(guideLevel)}
						onchange={(g) => onguide(GUIDE_LEVEL[g])}
						disabled={offline}
						aria-labelledby={guideId}
						aria-describedby={off}
					/>
				</div>
			</div>

			{#if ready && !open}
				<span class="ready"
					><Tag
						variant="ok"
						icon={Check}
						label={waitingFor ? t.turn.deck.readyTag(waitingFor) : t.turn.deck.readyTagTv}
					/></span
				>
			{/if}

			<div class="go" data-region="turn-actions">
				{#if open}
					<Button
						variant="primary"
						size="action"
						block
						disabled={offline}
						disabledReason={why}
						bind:ref={actBtn}
						onclick={onsolo}><Mic aria-hidden="true" />{t.turn.singSolo}</Button
					>
				{:else if ready}
					<Button
						variant="quiet"
						size="action"
						block
						disabled={offline}
						disabledReason={why}
						bind:ref={actBtn}
						onclick={() => onready(false)}>{t.turn.notReady}</Button
					>
				{:else}
					<Button
						variant="primary"
						size="action"
						block
						loading={readyPending}
						disabled={offline}
						disabledReason={why}
						bind:ref={actBtn}
						onclick={() => onready(true)}><Check aria-hidden="true" />{t.turn.imReady}</Button
					>
				{/if}
				<div class="textrow">
					<button class="lnk" type="button" disabled={offline} aria-describedby={off} onclick={onlater}
						>{open ? t.turn.deck.waitTurn : t.turn.letOthers}</button
					>
					<button class="lnk" type="button" disabled={offline} aria-describedby={off} onclick={onleave}
						>{t.turn.leave}</button
					>
				</div>
			</div>
		</div>
	</div>
</main>

<style>
	main {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
	}
	.bd {
		box-sizing: border-box;
		width: 100%;
		/* The Now bar /turn docks under this screen (G-23 §3) publishes its height. */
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
	/* §3 the deck card: the pink tube. */
	.deck {
		display: grid;
		gap: var(--enc-space-base);
		padding: var(--enc-space-xl) var(--enc-space-lg);
		border: var(--enc-border-tube) solid var(--enc-color-accent-primary);
		border-radius: var(--enc-radius-lg);
		background: var(--enc-color-surface-base);
		--enc-glow-color: var(--enc-color-accent-primary);
		box-shadow: var(--enc-glow-md);
	}
	.deck p {
		margin: 0;
	}
	.eyebrow,
	.when,
	.small {
		color: var(--enc-color-text-secondary);
	}
	.small {
		font-size: var(--enc-font-size-phone-small);
	}
	.sign {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-display);
		line-height: var(--enc-font-line-height-tight);
		/* Cream letters; the pink is the glow (`.deck` sets it), as the prototype's neon sign. */
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
		outline: none;
	}
	/* §9: the neon breathes with the phase's hum, as opacity only; steady with reduced motion. */
	.sign::before {
		content: attr(data-t) / '';
		animation: deck-hum var(--enc-phase-hum, var(--enc-motion-duration-hum)) var(--enc-motion-easing-hum) infinite
			alternate;
	}
	.sign.lit {
		animation: deck-flicker var(--enc-motion-duration-flicker) steps(1) both;
	}
	@keyframes deck-hum {
		to {
			opacity: 0;
		}
	}
	@keyframes deck-flicker {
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
	@media (prefers-reduced-motion: reduce) {
		.sign::before,
		.sign.lit {
			animation: none;
		}
	}
	:global(html[data-motion='reduce']) .sign::before,
	:global(html[data-motion='reduce']) .sign.lit {
		animation: none;
	}
	@media (max-width: 22.5em) {
		.sign {
			font-size: var(--enc-font-size-phone-heading);
		}
		.deck {
			padding: var(--enc-space-lg) var(--enc-space-md);
		}
		.go {
			margin-inline: calc(-1 * var(--enc-space-md));
			padding-inline: var(--enc-space-md);
		}
	}
	:global(html[data-text='130']) .sign {
		font-size: var(--enc-font-size-phone-heading);
	}
	:global(html[data-text='130']) .deck {
		padding: var(--enc-space-lg) var(--enc-space-md);
	}
	:global(html[data-text='130']) .go {
		margin-inline: calc(-1 * var(--enc-space-md));
		padding-inline: var(--enc-space-md);
	}
	.together {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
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
	.prep {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.ctls {
		display: grid;
		gap: var(--enc-space-md);
	}
	/* The prototype's `.ctlab`: condensed, `2xs` over its control. */
	.ctl {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	.ctlab {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
	}
	.ctlab :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-add);
	}
	.ready {
		justify-self: start;
	}
	/* §3 row 9: sticky to the bottom of the scroll (above the Now bar) inside the card, bleeding to its edges. */
	.go {
		position: sticky;
		bottom: var(--dock-h, 0rem);
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0 calc(-1 * var(--enc-space-lg)) calc(-1 * var(--enc-space-xl));
		padding: var(--enc-space-md) var(--enc-space-lg) var(--enc-space-xl);
		border-radius: 0 0 var(--enc-radius-lg) var(--enc-radius-lg);
		background: linear-gradient(to bottom, transparent, var(--enc-color-surface-base) var(--enc-space-md));
	}
	.textrow {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		column-gap: var(--enc-space-lg);
	}
	/* The 44 px target is padding the row doesn't make room for, as the prototype's `.lnk`: one line tall in the card. */
	.lnk {
		display: inline-block;
		padding: calc((var(--enc-size-tap-min) - 1lh) / 2) 0;
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		border: 0;
		background: none;
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		/* The prototype's `.lnk`: cyan, as every text action on the phone. */
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	.lnk:disabled {
		color: var(--enc-color-text-dim);
		cursor: not-allowed;
	}
</style>
