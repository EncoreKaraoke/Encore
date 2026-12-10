<!-- C11 LyricJoin (T-04 §3): the small QR and "Join / PINE 42" at the bottom band's end. One <svg>, one <path>. -->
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
		<p class="words">
			<span>{t.tv.join.label}</span>
			<span class="code">{t.tv.code(room.code)}</span>
		</p>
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
		fill: var(--enc-color-ink-2);
	}
	.words {
		display: grid;
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-tv960-secondary);
		font-weight: var(--enc-font-weight-bold);
		line-height: 1.1;
		color: var(--enc-color-text-primary);
	}
	.code {
		font-variant-numeric: tabular-nums;
		text-transform: uppercase;
	}
</style>
