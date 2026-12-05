<!-- T-16 The TV can't reach the box (screens/tv/T-16): the socket has been off for over 3 s between songs (TvApp's
  `offlineMs`; mid-song T-04 stays). Hands off (R4C-18): it retries by itself, phones stay in, and the fix if it
  doesn't is on a phone. Two columns: the state on the left, the last known join QR on the right (still valid for
  phones that can reach the box). The retry line counts down to PartyClient's next attempt (`party.retryAt`, AR-25)
  on frame.ts's one 1 Hz tick, which writes its text and nothing else. Nothing takes focus. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv';
	import { party } from '$lib/party/store.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import TvQr from '../qr/TvQr.svelte';
	import { onFrame } from '../frame';
	import { retryLine } from './offline';

	let { tv }: { tv: TvSnapshot } = $props();

	let line = $state<HTMLElement>();
	$effect(() => {
		const el = line;
		if (!el) return;
		const at = party.retryAt;
		const write = () => void (el.textContent = retryLine(at, Date.now()));
		write();
		// TVS-25: the countdown is the one frame.ts user here, at 1 Hz.
		return onFrame(write, { fps: 1 });
	});
</script>

<div class="offline" data-offline>
	<div class="l">
		<Wifi class="icon" aria-hidden="true" />
		<h1 class="hero">{t.tv.t16.hero}</h1>
		<p class="body">{t.tv.t16.body}</p>
		<p class="retry"><span class="spin" aria-hidden="true"></span><span bind:this={line} aria-live="polite"></span></p>
		<p class="body">{t.tv.t16.stuck}</p>
	</div>
	<div class="r">
		<TvQr svg={tv.room.qrSvg} code={tv.room.code} size="tv-mid" />
		<p class="join">{t.tv.t02.joinAt(tv.room.address)}</p>
		<p class="code" data-tv-code={tv.room.code}>{t.tv.code(tv.room.code)}</p>
	</div>
</div>

<style>
	/* T-16 §3 at 960 × 540: the state 616 wide on the left, the QR column 200 on the right, 48 apart, centred. */
	.offline {
		display: grid;
		grid-template-columns: minmax(0, 1fr) calc(100vw * 200 / 960);
		grid-template-rows: minmax(0, 1fr);
		column-gap: var(--enc-space-3xl);
		align-items: center;
		block-size: 100%;
	}
	.l {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--enc-space-base);
		min-inline-size: 0;
	}
	p,
	h1 {
		margin: 0;
	}
	.l :global(.icon) {
		inline-size: 4rem;
		block-size: 4rem;
		color: var(--enc-color-status-info-fg);
	}
	.hero {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-tv960-lyric);
		line-height: var(--enc-font-line-height-tight);
	}
	.body {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
	}
	.retry {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-tv960-name);
		color: var(--enc-color-status-info-fg);
	}
	/* The one loop here, a compositor rotate; under reduced motion a static arc. */
	.spin {
		flex: none;
		inline-size: 1.5rem;
		block-size: 1.5rem;
		border: var(--enc-border-tv-tube) solid var(--enc-color-border-subtle);
		border-block-start-color: var(--enc-color-status-info-fg);
		border-radius: var(--enc-radius-tv-pill);
	}
	@media (prefers-reduced-motion: no-preference) {
		.spin {
			animation: spin var(--enc-motion-duration-spin) linear infinite;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
	.r {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--enc-space-sm);
		text-align: center;
	}
	/* §3: the plate is 160, a frame box (02 C14: tv-mid is 120 to 160 by screen). */
	.r :global([data-size='tv-mid']) {
		inline-size: min(10rem, calc(100vh * 160 / 540));
	}
	.join {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-name);
		overflow-wrap: anywhere;
	}
	.code {
		font-size: var(--enc-font-size-tv960-heading);
		font-variant-numeric: tabular-nums;
	}
</style>
