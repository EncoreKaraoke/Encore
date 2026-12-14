<!-- C14 on the TV (SHARED §3, TV-18): the server's QR on a cyan-Ringed plate; the squares stay ink on paper, never
  glowing. Overlays, each an icon over its word: success ("Joined", the edge turns mint), expired, and the TV-only
  waiting (the edge dims, no Ring) and full (T-01 §3). -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import { qrOfSvg, withQuiet } from './tv-qr';
	import type { JoinShow } from '../on-screen';

	interface TvQrProps {
		/** `snapshot.room.qrSvg`; null with no join address (TVS-52). */
		svg: string | null;
		code: string;
		size: 'tv-attract' | 'tv-corner' | 'tv-mid';
		state?: 'default' | 'success' | 'expired' | 'loading' | 'waiting' | 'full';
		/** D-44's `tvOnScreen` (`joinShow`): the plate, the room code alone in its place, or nothing. */
		show?: JoinShow;
	}

	let { svg, code, size, state = 'default', show = 'qr' }: TvQrProps = $props();
	const read = $derived(state === 'loading' ? null : svg ? qrOfSvg(svg) : null);
	// The corner plate is 86 px at 720p: with the server's 4 quiet modules and rem padding its squares came to about a
	// pixel each. It keeps 2, and its paper padding is the rest of the quiet zone.
	const shape = $derived(read && size === 'tv-corner' ? withQuiet(read, 2) : read);
	const OVERLAY: Partial<Record<NonNullable<TvQrProps['state']>, { word?: string; icon: typeof Check }>> = {
		success: { word: t.tv.qr.joined, icon: Check },
		expired: { word: t.tv.qr.expired, icon: Clock },
		waiting: { word: t.tv.qr.waiting, icon: Clock },
		// Full is the hero's word beside it (T-01, #4830): the plate shows the icon alone.
		full: { icon: People }
	};
	const overlay = $derived(OVERLAY[state] ?? null);
</script>

{#if show === 'qr'}
	<div
		class="plate"
		data-size={size}
		data-state={state}
		role="img"
		aria-label={`${t.tv.join.label} ${t.tv.code(code)}`}
	>
		{#if shape}
			<svg class="qr" viewBox={shape.viewBox} shape-rendering="crispEdges" aria-hidden="true"><path d={shape.d} /></svg>
		{:else}
			<!-- TVS-52 (DL-BLD-170, #5420): no QR yet (no join address, #5273): the plate keeps its box and shows the
			  loading icon alone, no word; the screen draws the code in its own place. A still arc: no layer. -->
			<span class="qr wait" data-join="none" aria-hidden="true"
				><svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 1 9 9" /></svg></span
			>
		{/if}
		{#if overlay}
			{@const Icon = overlay.icon}
			<span class="ovl" aria-hidden="true"
				><Icon class="ovl-icon" />{#if overlay.word}<span>{overlay.word}</span>{/if}</span
			>
		{/if}
	</div>
{:else if show === 'code'}
	<p class="code-only" data-size={size}><span>{t.tv.join.label}</span><span class="code">{t.tv.code(code)}</span></p>
{/if}

<style>
	/* The Ring in cyan on the plate only (04 §4.1); the code's squares carry no glow at any phase (TV-18). */
	.plate {
		position: relative;
		display: grid;
		place-items: center;
		padding: var(--enc-space-sm);
		border: var(--enc-border-tv-tube) solid var(--enc-color-sign-cyan-tube);
		outline: var(--enc-border-tv-hairline) solid
			color-mix(in srgb, var(--enc-color-sign-cyan-tube) calc(40% * var(--enc-phase-glow-strength, 1)), transparent);
		outline-offset: var(--enc-border-tv-tube);
		border-radius: var(--enc-radius-tv-row);
		/* Paper and ink as the phone's C14 plate (QrBlock). */
		background: var(--enc-color-text-primary);
		contain: layout paint;
	}
	/* Frame boxes (04 TV-01): sized by the viewport so font scale 1.3 grows the text around them, not the code. T-01's
	   plate is 288 at 960 × 540: a 3 px edge in `sign.cyan.glow` and 16 px padding round a 250 px code (T-01 §3). */
	[data-size='tv-attract'] {
		inline-size: min(18rem, 30vw);
		padding: min(1rem, calc(30vw / 18));
		border-width: min(var(--enc-border-tv-tube-pressed), calc(30vw / 96));
		border-color: var(--enc-color-sign-cyan-glow);
	}
	[data-size='tv-mid'] {
		inline-size: min(10rem, 19vh);
	}
	/* The padding is a frame box too (3 px at 540 tall), so 1.3 doesn't take the code's room. */
	[data-size='tv-corner'] {
		inline-size: min(3.875rem, 12vh);
		padding: min(0.1875rem, 0.556vh);
	}
	[data-state='success'] {
		border-color: var(--enc-color-status-ok-fg);
		outline-color: color-mix(
			in srgb,
			var(--enc-color-status-ok-fg) calc(40% * var(--enc-phase-glow-strength, 1)),
			transparent
		);
	}
	[data-state='waiting'] {
		border-color: var(--enc-color-sign-cyan-dim);
		outline: none;
	}
	/* The code in the plate's place (D-44 `qr: off` with `code` on): LyricJoin's words, a size up on the big plates. */
	.code-only {
		display: grid;
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-bold);
		line-height: 1.1;
		color: var(--enc-color-text-primary);
	}
	.code-only:not([data-size='tv-corner']) {
		font-size: var(--enc-font-size-tv960-heading);
	}
	.code-only .code {
		font-variant-numeric: tabular-nums;
		text-transform: uppercase;
	}
	.qr {
		inline-size: 100%;
		block-size: auto;
		fill: var(--enc-color-text-on-paper);
		border-radius: var(--enc-radius-tv-xs);
	}
	/* The QR's square, so the plate is the same size with or without one. */
	.wait {
		display: grid;
		place-items: center;
		aspect-ratio: 1;
	}
	.wait svg {
		inline-size: 40%;
		fill: none;
		stroke: var(--enc-color-text-on-paper);
		stroke-width: 3;
		stroke-linecap: round;
	}
	/* The plate is a frame box, so the overlay is too: each size stops at its 1.0 value at 540 tall (1rem is 2.963vh),
	   and at font scale 1.3 the icon and words keep their 1.0 sizes (20 px words, the TV floor) inside it. */
	.ovl {
		position: absolute;
		inset: min(var(--enc-space-sm), 1.778vh);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: min(0.6rem, 1.778vh);
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-surface-base);
		padding: min(var(--enc-space-2xs), 1.037vh);
		color: var(--enc-color-text-primary);
		font-size: min(var(--enc-font-size-tv960-secondary), 3.704vh);
		font-weight: var(--enc-font-weight-semibold);
		line-height: var(--enc-font-line-height-tight);
		text-align: center;
	}
	[data-size='tv-attract'] .ovl {
		inset: min(1rem, calc(30vw / 18));
		font-size: min(var(--enc-font-size-tv960-heading), calc(30vw / 9));
	}
	.ovl :global(.ovl-icon) {
		inline-size: min(1.5rem, 4.444vh);
		block-size: min(1.5rem, 4.444vh);
		flex: none;
	}
	/* 54 px at 960 (T-01 §3), a frame box like the plate. */
	[data-size='tv-attract'] .ovl :global(.ovl-icon) {
		inline-size: min(3.375rem, 5.625vw);
		block-size: min(3.375rem, 5.625vw);
	}
</style>
