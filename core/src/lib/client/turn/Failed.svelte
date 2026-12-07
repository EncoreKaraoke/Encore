<!-- G-25 Song didn't play: your song failed, and you keep your spot (D-11). "Hold on, Sam" in lilac, the failed song,
  the plate saying so (the box's admin was told), then Sing {another of yours} instead, or Pick another song, and Try
  this one again until the turn's one retry is spent. No bloom, no ignition, nothing moves (R4A-13). -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import type { PersonView, SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import TurnSong from './TurnSong.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';

	interface Props {
		/** `played`: it failed on the TV (G-25). `cant` / `held`: your next song can't be made, or waits for a maker,
		 *  so Try again makes it again and nobody was told (D-11, D-12). */
		cause?: 'played' | 'cant' | 'held';
		me: PersonView;
		partner: PersonView | null;
		song: SongView;
		/** The box's admin, when known (D-11). */
		admin: string | null;
		/** Another ready song of yours to sing instead, or null. */
		next: { title: string } | null;
		canRetry: boolean;
		offline: boolean;
		pending: boolean;
		onswap: () => void;
		onpick: () => void;
		onretry: () => void;
	}
	let {
		cause = 'played',
		me,
		partner,
		song,
		admin,
		next,
		canRetry,
		offline,
		pending,
		onswap,
		onpick,
		onretry
	}: Props = $props();

	const f = t.turn.fail;
	const lead = $derived(cause === 'cant' ? f.cantLead : cause === 'held' ? f.heldLead : f.plateLead);
	const body = $derived(
		cause === 'played' ? `${f.plateBody} ${admin ? t.fail.adminTold(admin) : t.fail.adminToldAnon}` : f.plateBody
	);
	const why = $derived(offline ? t.state.conn.wait : undefined);

	// Offline, Try this one again points at the primary's reason, so the sentence is said once (as G-15, G-23).
	let primary = $state<HTMLElement | null>(null);
	let off = $state<string | undefined>();
	$effect(() => {
		const away = offline && !!next;
		void primary;
		void tick().then(() => (off = away ? (primary?.getAttribute('aria-describedby') ?? undefined) : undefined));
	});

	let heading = $state<HTMLElement | null>(null);
	$effect(() => heading?.focus({ preventScroll: true }));
</script>

<!-- `data-ui="enc"` is the shell's, one root for the page (AR-09). -->
<main
	data-region="turn"
	data-turn-screen={cause === 'played' ? 'failed' : 'cant'}
	data-fail={cause}
	data-screen="G-25"
	aria-label={cause === 'played' ? f.label : lead}
>
	<div class="bd">
		<ScreenBanner />
		<div class="hero" data-region="turn-hero">
			<div class="chips">
				<SingerChip person={me} size="lg" />
				{#if partner}<SingerChip person={partner} size="lg" />{/if}
			</div>
			<h1 class="sign neon-text" data-t={t.turn.fail.title(me.firstName)} tabindex="-1" bind:this={heading}>
				{t.turn.fail.title(me.firstName)}
			</h1>
		</div>

		<TurnSong song={song} />

		<div class="plate" role="alert" data-region="turn-fail">
			<AlertIcon aria-hidden="true" />
			<p><b>{lead}</b> {body}</p>
		</div>

		<div class="go" data-region="turn-actions">
			{#if next}
				<Button
					variant="primary"
					size="action"
					block
					loading={pending}
					disabled={offline}
					disabledReason={why}
					bind:ref={primary}
					onclick={onswap}><Mic aria-hidden="true" />{t.turn.fail.singInstead(next.title)}</Button
				>
			{:else}
				<!-- Navigation only, so it works offline too (§5). -->
				<Button variant="primary" size="action" block onclick={onpick}
					><Browse aria-hidden="true" />{t.turn.fail.pickAnother}</Button
				>
			{/if}
			{#if canRetry}
				<!-- With Sing … instead above it, the reason is the primary's; else this one says it. -->
				<Button
					variant="quiet"
					size="action"
					block
					disabled={offline}
					disabledReason={next ? undefined : why}
					aria-describedby={off}
					onclick={onretry}><Restart aria-hidden="true" />{cause === 'played' ? f.retry : t.state.tryAgain}</Button
				>
			{/if}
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
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		width: 100%;
		padding: var(--enc-space-base) var(--enc-space-base) var(--enc-space-xl);
	}
	@media (min-width: 37.5em) {
		.bd {
			/* The prototype's moment column is 1.3 phones of content, with the inset outside it. */
			max-width: calc(var(--enc-size-phone) * 1.3 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	/* The prototype draws this as You're up's `.yu`: the chip row and sign are rows of `.bd`, `lg` apart. */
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
	/* §3 row 2: the sign glows lilac (accent.late), not pink. Its letters are cream, as every neon sign's are. */
	.sign {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-sign);
		/* The prototype's `.yu .sign`, as You're up's. */
		line-height: 0.95;
		letter-spacing: var(--enc-font-tracking-display);
		overflow-wrap: anywhere;
		color: var(--enc-color-text-primary);
		--enc-glow-color: var(--enc-color-accent-late);
		outline: none;
	}
	/* The glow is a copy of the words, so screen readers skip it. */
	.sign::before {
		content: attr(data-t) / '';
	}
	@media (max-width: 22.5em) {
		.sign {
			font-size: var(--enc-font-size-phone-heading);
		}
	}
	:global(html[data-text='130']) .sign {
		font-size: var(--enc-font-size-phone-heading);
	}
	/* §3 row 4: the error plate. */
	.plate {
		display: flex;
		gap: var(--enc-space-sm);
		align-items: flex-start;
		padding: var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-status-error-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-error-plate);
		color: var(--enc-color-status-error-text);
	}
	.plate :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-error-fg);
	}
	.plate p {
		margin: 0;
	}
	.plate b {
		display: block;
	}
	/* §3 row 5: pinned to the bottom of the scroll, so both actions stay in view at 320 × 130 %. */
	.go {
		display: grid;
		gap: var(--enc-space-sm);
		margin-top: auto;
		position: sticky;
		bottom: 0;
		padding-top: var(--enc-space-lg);
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg) var(--enc-space-lg));
	}
	/* Wide, centred on the page as You're up; after `.go`, so these win over its sticky bottom. */
	@media (min-width: 64em) {
		.bd {
			margin-block: auto;
		}
		.go {
			margin-top: 0;
			position: static;
			background: none;
		}
	}
</style>
