<!-- C11 BottomBand (T-04 §3, §5): progress, time, one Next up line, the beat dots and the join mark. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import type { Phase } from '$lib/contract';
	import type { TvTurnView } from '$lib/party/types';
	import LyricJoin from './LyricJoin.svelte';
	import StageChip from './StageChip.svelte';
	import type { StageRoom } from './types';

	let {
		position,
		durationSec,
		nextUp,
		lastCall,
		phase,
		slow = false,
		reconnecting = false,
		paused = false,
		room
	}: {
		position: number;
		durationSec: number;
		nextUp: TvTurnView | null;
		lastCall: boolean;
		phase: Phase;
		slow?: boolean;
		reconnecting?: boolean;
		paused?: boolean;
		room: StageRoom;
	} = $props();

	const fraction = $derived(durationSec > 0 ? Math.min(1, Math.max(0, position / durationSec)) : 0);
	const soon = $derived(nextUp !== null && durationSec - position <= 20);
	const tag = $derived(reconnecting ? t.tv.t04.reconnecting : slow ? t.tv.t04.catchingUp : null);
	const beat = $derived(!paused && phase !== 'late');
	const edge = $derived(nextUp ? `var(--enc-color-singer-${nextUp.singer.slot})` : undefined);
</script>

<footer class="band">
	<div class="track" aria-hidden="true">
		<div class="fill" style:transform={`scaleX(${fraction})`}></div>
	</div>
	<div class="row">
		<p class="time" data-damage-exempt="time">{t.tv.t04.time(position, durationSec)}</p>
		{#if nextUp}
			<!-- Both looks are built up front and switched by opacity only (T-04 §5, TV-74). -->
			<p class="next" data-soon={soon ? '' : undefined} style:--edge={edge}>
				<span class="overlay" aria-hidden="true"></span>
				<span class="labels">
					<span class="label" data-look="next">{t.tv.t04.nextUp}</span>
					<span class="label" data-look="ready">{t.tv.t04.getReady}</span>
				</span>
				<StageChip person={nextUp.singer} partner={nextUp.partner ?? undefined} size="sm" />
				<span class="song">{nextUp.song.title}</span>
			</p>
		{:else}
			<p class="next sentence">{lastCall ? t.tv.t04.lastSong : t.tv.t04.nobodyNext}</p>
		{/if}
		{#if tag}
			<p class="tag" data-damage-exempt="beat">
				<svg class="spin" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 1 9 9" /></svg>
				<span>{tag}</span>
			</p>
		{:else if beat}
			<span class="beat" aria-hidden="true" data-damage-exempt="beat">
				<i></i><i></i><i></i><i></i>
			</span>
		{/if}
		<LyricJoin room={room} />
	</div>
</footer>

<style>
	.band {
		display: grid;
		gap: var(--enc-space-sm);
		contain: layout paint;
	}
	.track {
		block-size: var(--enc-space-2xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-border-subtle);
		overflow: hidden;
	}
	.fill {
		block-size: 100%;
		background: var(--enc-color-accent-add);
		transform-origin: left center;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-base);
		min-width: 0;
		min-block-size: var(--enc-space-3xl);
	}
	.time {
		flex: none;
		inline-size: 6.5em;
		margin: 0;
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-secondary);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	.next {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: 0 1 auto;
		min-width: 0;
		margin: 0 auto 0 0;
		padding: var(--enc-space-2xs) var(--enc-space-base);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-base);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-body);
		white-space: nowrap;
	}
	/* A sentence folds to two lines at 1.3 rather than lose its end (TV-01: fold, never clip). */
	.sentence {
		white-space: normal;
		border-radius: var(--enc-radius-tv-row);
		color: var(--enc-color-text-secondary);
	}
	.overlay {
		position: absolute;
		inset: calc(-1 * var(--enc-border-tv-hairline));
		border: var(--enc-border-tv-tube) solid var(--edge);
		border-radius: inherit;
		background: var(--enc-color-surface-raised);
		opacity: 0;
		pointer-events: none;
	}
	.labels {
		position: relative;
		display: grid;
		flex: none;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-secondary);
	}
	.label {
		grid-area: 1 / 1;
	}
	.label[data-look='ready'] {
		opacity: 0;
		color: var(--enc-color-text-primary);
	}
	.next > :global(.chip) {
		flex: none;
	}
	.next > :global(.chip),
	.song {
		position: relative;
	}
	.song {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--enc-color-text-secondary);
	}
	/* Get ready: the overlay brightens once over flicker-tv in opacity steps; the labels switch at once. */
	.next[data-soon] .overlay {
		opacity: 1;
		animation: brighten var(--enc-motion-duration-flicker-tv) steps(1, end) 1;
	}
	.next[data-soon] .label[data-look='next'] {
		opacity: 0;
	}
	.next[data-soon] .label[data-look='ready'] {
		opacity: 1;
	}
	.next[data-soon] .song {
		color: var(--enc-color-text-primary);
	}
	@keyframes brighten {
		0% {
			opacity: 0;
		}
		15% {
			opacity: 0.6;
		}
		25% {
			opacity: 0.1;
		}
		50% {
			opacity: 0.8;
		}
		60% {
			opacity: 0.3;
		}
		100% {
			opacity: 1;
		}
	}
	.beat {
		display: flex;
		gap: var(--enc-space-xs);
		flex: none;
	}
	.beat i {
		inline-size: var(--enc-space-xs);
		block-size: var(--enc-space-xs);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-accent-add);
		animation: beat 500ms ease-out infinite;
	}
	.beat i:nth-child(2) {
		animation-delay: 125ms;
	}
	.beat i:nth-child(3) {
		animation-delay: 250ms;
	}
	.beat i:nth-child(4) {
		animation-delay: 375ms;
	}
	@keyframes beat {
		0% {
			transform: scale(1.4);
			opacity: 1;
		}
		100% {
			transform: scale(1);
			opacity: 0.5;
		}
	}
	:global(html[data-motion='reduce']) .beat {
		display: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.beat {
			display: none;
		}
	}
	.tag {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: none;
		margin: 0;
		padding: var(--enc-space-3xs) var(--enc-space-md);
		border-radius: var(--enc-radius-tv-pill);
		background: var(--enc-color-surface-raised);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-secondary);
		color: var(--enc-color-text-secondary);
	}
	.spin {
		inline-size: 1.25rem;
		block-size: 1.25rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
		stroke-linecap: round;
		animation: spin 800ms linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
</style>
