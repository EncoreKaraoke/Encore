<!-- C11 LyricJoin (T-04 §3): the room code at the bottom band's end, no "Join" (DL-OWN-24); the small QR beside it only
  with D-44's `qr: always`. One <svg>, one <path>. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import type { JoinShow } from '../on-screen';
	import type { StageRoom } from './types';

	/** `show`: D-44's `tvOnScreen` mid-song (`joinShow`); the QR only with `qr: always`. */
	let { room, show = 'qr' }: { room: StageRoom; show?: JoinShow } = $props();
</script>

{#if show !== 'none'}
	<div class="join">
		<!-- #5273: no QR for an address no phone opens; the code stays. -->
		{#if show === 'qr' && room.qrPath}
			<svg
				class="qr"
				viewBox={room.viewBox ?? `0 0 ${room.qrSize} ${room.qrSize}`}
				shape-rendering="crispEdges"
				aria-hidden="true"
			>
				<path d={room.qrPath} />
			</svg>
		{/if}
		<p class="code">{t.tv.code(room.code)}</p>
	</div>
{/if}

<style>
	.join {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: none;
	}
	.qr {
		inline-size: var(--enc-space-3xl);
		block-size: var(--enc-space-3xl);
		padding: var(--enc-space-3xs);
		border-radius: var(--enc-radius-tv-xs);
		background: var(--enc-color-text-primary);
		fill: var(--enc-color-text-on-paper);
	}
	.code {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
		text-transform: uppercase;
		color: var(--enc-color-text-primary);
	}
</style>
