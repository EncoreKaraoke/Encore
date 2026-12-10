<!-- The corner QR plate (SHARED corner QR plate row, #3721): the label column "Join" / "PINE 42" beside the tv-corner
  plate, top-right in the safe frame, on T-02, T-03, T-05, T-08, T-09 and T-11. D-44's Join QR and Room code (`joinShow`):
  the code always rides with its QR, stands alone with `qr: off`, and with neither there is no corner. A screen whose
  column can fill the frame at 1.3 (T-03's sign) folds the label beside the plate with `fitCorner` (fit.ts). -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import TvQr from './TvQr.svelte';
	import { joinShow } from '../on-screen';

	let { room }: { room: TvSnapshot['room'] } = $props();

	// #5273: with no QR (a loopback-only box) the label column is the corner, the code shown once.
	const show = $derived(joinShow(room.settings.tvOnScreen, false));
	const plate = $derived(show === 'qr' && !!room.qrSvg);
</script>

{#if show !== 'none'}
	<div class="corner" data-corner-qr>
		<!-- `data-tv-code` carries the code as it is; the text is spaced for reading ("PINE 42"). -->
		<!-- `data-corner-label`: `fitCorner` may fold it beside the plate; with the code alone it never folds. -->
		<span class="join" data-corner-label={plate ? '' : undefined}
			><span data-corner-word>{t.tv.join.label}</span><span class="code" data-tv-code={room.code}
				>{t.tv.code(room.code)}</span
			></span
		>
		{#if plate}<TvQr svg={room.qrSvg} code={room.code} size="tv-corner" />{/if}
	</div>
{/if}

<style>
	.corner {
		position: absolute;
		inset-block-start: 0;
		inset-inline-end: 0;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		/* SHARED corner QR plate: ≈ 170 × 77, the 62 plate inside 2xs and a tube of border-subtle on the booth surface. */
		padding: var(--enc-space-2xs) var(--enc-space-2xs) var(--enc-space-2xs) var(--enc-space-sm);
		border: var(--enc-border-tv-tube) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-tv-row);
		background: var(--enc-color-surface-booth);
		font-size: var(--enc-font-size-tv960-secondary);
	}
	.join {
		display: flex;
		flex-direction: column;
		color: var(--enc-color-text-secondary);
	}
	/* `:global`, as only `fitCorner` sets these. */
	.join:global([hidden]),
	.join > :global([hidden]) {
		display: none;
	}
	/* The code stays when "Join" folds; where it still meets the sign, the corner closes up to it, and the code rides at
	   the plate's top rather than its middle, clear of a tall sign line under the corner (#4566, T-03's duet). */
	.corner:global([data-corner-tight]) {
		gap: var(--enc-space-2xs);
		padding-inline-start: var(--enc-space-2xs);
	}
	.corner:global([data-corner-tight]) .join {
		align-self: flex-start;
	}
	.code {
		font-size: var(--enc-font-size-tv960-name);
		color: var(--enc-color-text-primary);
	}
</style>
