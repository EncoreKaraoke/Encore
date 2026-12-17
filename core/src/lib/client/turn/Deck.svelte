<!-- G-23 On deck: "You're next, about 3 min." The warm-up card: the song before yours, your song, the key and the guide
  voice set here so You're up is one tap, then I'm ready. An open duet nobody claimed asks Sing it solo or Wait a turn;
  a song still being made says so. "You're next" flickers on once per turn (the flicker-on exception), never with
  reduced motion. It is the Now bar drawer's subpage (DL-BLD-205): Back, at the top, returns to the drawer's parts. -->
<script lang="ts">
	import { tick } from 'svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import { t } from '$lib/copy';
	import { motion } from '$lib/design/motion';
	import type { PersonView, SongView } from '$lib/party/types';
	import type { KeyChange } from '$lib/contract/state';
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
	import { tapOfflineSoon } from '$lib/components/enc/disclosure/tap-offline';
	import TurnSong from './TurnSong.svelte';
	import { guideName } from './turnState';
	import { GUIDE_LEVEL } from './deck';

	interface Props {
		turnId: string;
		me: PersonView;
		/** A joined duet's other singer. */
		mate: PersonView | null;
		/** This phone is the turn's joined partner, not its singer: the key and Wait a turn are the singer's (D-07). */
		partner: boolean;
		song: SongView;
		when: string;
		keyShift: number;
		/** #4514: the box made the song in this key, so the TV plays it pre-shifted. */
		keyReady?: boolean;
		/** #5645 `party.keyChange`: how the key is heard. `off` waits, as on G-26; `made` says whether the box made it. */
		keyChange: KeyChange;
		/** #5645: the box tried this key and couldn't make it. */
		keyUnmade?: boolean;
		guideLevel: number | null;
		/** #5784: the song is made and has no guide mix (`Song.hasGuide`, `hasGuidingTrack`), so the guide is off, as on
		 *  the Sound sheet. A song still being made may get one, so its preset stays open. */
		noGuide: boolean;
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
		/** Leave the line; on the partner's card, I drop out. */
		onleave: () => void;
		onswap: () => void;
		/** The drawer's song card, on the same entry. */
		onback: () => void;
	}
	let {
		turnId,
		me,
		mate,
		partner,
		song,
		when,
		keyShift,
		keyReady = false,
		keyChange,
		keyUnmade = false,
		guideLevel,
		noGuide,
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
		onswap,
		onback
	}: Props = $props();

	const guideId = $props.id();
	const canKey = $derived(keyChange !== 'off');
	// With no guide mix nothing sounds, so a preset would promise a guide: the switch shows Off, dimmed with the reason.
	const guideWhy = $derived(noGuide ? t.turn.sound.guideOff : undefined);
	// #5645: the key's tag. A made key plays on any TV, so its tag shows even off; made ahead, the key is heard only
	// once it's made, so the tag says how that's going.
	const keyTag = $derived.by((): { variant: 'ok' | 'neutral' | 'warn'; label: string } | null => {
		if (keyShift === 0) return null;
		if (keyReady) return { variant: 'ok', label: t.turn.deck.keyReady(keyShift) };
		if (keyChange !== 'made') return null;
		return keyUnmade
			? { variant: 'warn', label: t.turn.deck.keyUnmade(keyShift) }
			: { variant: 'neutral', label: t.turn.deck.keyMaking(keyShift) };
	});
	// AR-23 and S-01 §6: offline every control waits, aria-disabled and focusable, and a tap toasts; the drawer's
	// Reconnecting chip says why, so no reason line.
	const gated = (fn: () => void) => () => (offline ? tapOfflineSoon() : fn());
	// #5136: the footer's main button is swapped for another (I'm ready, I'm not ready, Sing it solo); focus follows it
	// rather than dropping to the page.
	let actBtn = $state<HTMLElement | null>(null);
	$effect.pre(() => {
		void open;
		void ready;
		// Before the swap: was the button going away the focused one?
		const had = !!actBtn && document.activeElement === actBtn;
		if (had) void tick().then(() => actBtn?.focus());
	});

	// §9: "You're next" flickers on once per turn per phone (sessionStorage), never under reduced motion.
	let lit = $state(false);
	$effect(() => {
		const key = `enc-deck-lit:${turnId}`;
		if (sessionStorage.getItem(key)) return;
		sessionStorage.setItem(key, '1');
		if (!motion.reduced) lit = true;
	});
	// §6: focus on the sign on arrival.
	let heading = $state<HTMLElement | null>(null);
	$effect(() => heading?.focus({ preventScroll: true }));
</script>

<section data-region="turn" data-turn-screen="deck" data-screen="G-23" aria-label={t.turn.deck.label}>
	<div class="bd">
		<div class="head" data-region="deck-head">
			<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={onback}
				><Back aria-hidden="true" /></Button
			>
		</div>
		<div class="deck" data-region="turn-deck">
			<div data-motion-exception="flicker-on">
				<h1 class="sign neon-text" class:lit={lit} data-t={t.nowbar.youreNext} tabindex="-1" bind:this={heading}>
					{t.nowbar.youreNext}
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
					<p><b>{t.turn.deck.noPartner}</b></p>
				</div>
			{/if}
			{#if preparing}
				<div class="plate" role="status" data-region="turn-prep">
					<Alert aria-hidden="true" />
					<div class="prep">
						<p><b>{t.turn.deck.prepTitle}</b></p>
						<!-- #4656: Wait a turn is the actions' own link below, so the plate offers only another song. -->
						<div class="textrow">
							<button class="lnk" type="button" aria-disabled={offline || undefined} onclick={gated(onswap)}
								>{t.turn.deck.prepSingOther}</button
							>
						</div>
					</div>
				</div>
			{/if}

			<div class="ctls">
				{#if !partner}
					<div class="ctl">
						<!-- The prototype's control labels: key-up for Key, the guide wave for Guide voice. -->
						<p class="ctlab"><KeyUp aria-hidden="true" />{t.turn.sound.key}</p>
						<KeyStepper
							value={canKey || keyReady ? keyShift : 0}
							min={-4}
							max={4}
							onchange={onkey}
							disabled={!canKey}
							disabledReason={canKey ? undefined : t.turn.sound.keyOff}
							offline={offline && canKey}
						/>
						{#if keyTag}
							<span
								class="keyready"
								data-region={keyTag.variant === 'ok' ? 'turn-key-ready' : 'turn-key-made'}
								role="status"
								><Tag
									variant={keyTag.variant}
									icon={keyTag.variant === 'ok' ? Check : keyTag.variant === 'warn' ? Alert : undefined}
									label={keyTag.label}
								/></span
							>
						{/if}
					</div>
				{/if}
				<div class="ctl">
					<p class="ctlab" id={guideId}><Guide aria-hidden="true" />{t.turn.sound.guide}</p>
					<GuideSwitch
						value={guideWhy ? 'off' : guideName(guideLevel)}
						onchange={(g) => onguide(GUIDE_LEVEL[g])}
						level={guideWhy ? 0 : guideLevel}
						onlevel={onguide}
						disabled={!!guideWhy}
						disabledReason={guideWhy}
						offline={offline && !guideWhy}
						aria-labelledby={guideId}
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
				<div class="pin">
					{#if open}
						<Button variant="primary" size="action" block offline={offline} bind:ref={actBtn} onclick={onsolo}
							><Mic aria-hidden="true" />{t.turn.singSolo}</Button
						>
					{:else if ready}
						<Button
							variant="quiet"
							size="action"
							block
							offline={offline}
							bind:ref={actBtn}
							onclick={() => onready(false)}>{t.turn.notReady}</Button
						>
					{:else}
						<Button
							variant="primary"
							size="action"
							block
							loading={readyPending}
							offline={offline}
							bind:ref={actBtn}
							onclick={() => onready(true)}><Check aria-hidden="true" />{t.turn.imReady}</Button
						>
					{/if}
				</div>
				<div class="textrow">
					{#if !partner}
						<button class="lnk" type="button" aria-disabled={offline || undefined} onclick={gated(onlater)}
							>{t.line.menuLater}</button
						>
					{/if}
					<!-- #5339: the partner leaves the duet, not the line (the turn is the singer's). -->
					<button class="lnk" type="button" aria-disabled={offline || undefined} onclick={gated(onleave)}
						>{partner ? t.turn.dropOut : t.turn.leave}</button
					>
				</div>
			</div>
		</div>
	</div>
</section>

<style>
	/* In the drawer's body (DL-BLD-205), which scrolls and pads it; the card's footer pins to that scroll's bottom. */
	section {
		width: 100%;
		container: deck / inline-size;
	}
	.bd {
		display: grid;
		gap: var(--enc-space-sm);
		padding-bottom: var(--enc-space-xl);
	}
	.head {
		display: flex;
	}
	.head :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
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
	/* G-23 §3: phone 320 (below 360, so a 360 phone keeps the full sizes). */
	@media (width < 22.5em) {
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
	.ready,
	.keyready {
		justify-self: start;
	}
	/* §3 row 9: sticky to the bottom of the drawer's scroll inside the card, bleeding to its edges. */
	.go {
		position: sticky;
		bottom: 0;
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0 calc(-1 * var(--enc-space-lg)) calc(-1 * var(--enc-space-xl));
		padding: var(--enc-space-md) var(--enc-space-lg) var(--enc-space-xl);
		border-radius: 0 0 var(--enc-radius-lg) var(--enc-radius-lg);
		background: linear-gradient(to bottom, transparent, var(--enc-color-surface-base) var(--enc-space-md));
	}
	/* #5402 (ruling A): in em, so it follows the text size. At 320 / 130 % only I'm ready is pinned and the links follow
	   it in the card, so the song card isn't covered; at 200 % nothing is pinned. */
	@container deck (width < 16em) {
		.go {
			display: contents;
		}
		.pin {
			position: sticky;
			bottom: 0;
			margin-inline: calc(-1 * var(--enc-space-md));
			padding: var(--enc-space-sm) var(--enc-space-md);
			background: linear-gradient(to bottom, transparent, var(--enc-color-surface-base) var(--enc-space-sm));
		}
	}
	/* 12em, not the page's 13em: the drawer's column is its padding narrower, and 320 at 130 % still pins (#5646). */
	@container deck (width < 12em) {
		.pin {
			position: static;
			margin-inline: 0;
			padding: 0;
			background: none;
		}
	}
	.textrow {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		column-gap: var(--enc-space-lg);
		/* Wrapped (320 at 130 %), the links' 44 px targets stay apart: Leave the line is never a near miss (#5193). */
		font-size: var(--enc-font-size-phone-small);
		row-gap: calc(var(--enc-size-tap-min) - 1lh);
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
	.lnk[aria-disabled='true'] {
		color: var(--enc-color-text-dim);
		cursor: not-allowed;
	}
</style>
