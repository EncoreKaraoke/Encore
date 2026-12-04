<!-- C14 on the TV (SHARED §3, TV-18): the server's QR on a cyan-Ringed plate; the squares stay ink on paper, never
  glowing. Overlays: success ("Joined"), expired, and the TV-only waiting and full (T-01). -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import { qrOfSvg } from './tv-qr';

	interface TvQrProps {
		/** `snapshot.room.qrSvg`. */
		svg: string;
		code: string;
		size: 'tv-attract' | 'tv-corner' | 'tv-mid';
		state?: 'default' | 'success' | 'expired' | 'loading' | 'waiting' | 'full';
	}

	let { svg, code, size, state = 'default' }: TvQrProps = $props();
	const shape = $derived(state === 'loading' ? null : qrOfSvg(svg));
	const OVERLAY = { success: t.tv.qr.joined, expired: t.tv.qr.expired, waiting: t.tv.qr.waiting, full: t.tv.qr.full };
	const overlay = $derived(state in OVERLAY ? OVERLAY[state as keyof typeof OVERLAY] : null);
</script>

<div class="plate" data-size={size} data-state={state} role="img" aria-label={`${t.tv.join.label} ${t.tv.code(code)}`}>
	{#if shape}
		<svg class="qr" viewBox={shape.viewBox} shape-rendering="crispEdges" aria-hidden="true"><path d={shape.d} /></svg>
	{/if}
	{#if overlay}<span class="ovl" aria-hidden="true">{overlay}</span>{/if}
</div>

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
	/* Frame boxes (04 TV-01): sized by the viewport so font scale 1.3 grows the text around them, not the code. */
	[data-size='tv-attract'] {
		inline-size: min(15rem, 28vh);
	}
	[data-size='tv-mid'] {
		inline-size: min(10rem, 19vh);
	}
	[data-size='tv-corner'] {
		inline-size: min(3.875rem, 12vh);
	}
	.qr {
		inline-size: 100%;
		block-size: auto;
		fill: var(--enc-color-text-on-paper);
	}
	.ovl {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		border-radius: inherit;
		background: var(--enc-color-surface-base);
		padding: var(--enc-space-2xs);
		color: var(--enc-color-text-primary);
		/* The plate is a frame box, so at font scale 1.3 the words get the smaller TV size to stay inside it. */
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-semibold);
		line-height: var(--enc-font-line-height-tight);
		text-align: center;
	}
</style>
