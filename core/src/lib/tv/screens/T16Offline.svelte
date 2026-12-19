<!-- T-16 The TV can't reach the box (screens/tv/T-16): the socket has been off for over 3 s between songs (TvApp's
  `offlineMs`; mid-song T-04 stays). Hands off (R4C-18): it retries by itself, phones stay in, and the fix if it
  doesn't is on a phone. Two columns: the state on the left, the last known join QR on the right (still valid for
  phones that can reach the box). The retry line counts down to PartyClient's next attempt (`link.retryAt`, AR-25)
  on frame.ts's one 1 Hz tick, which writes its text and counts attempts. Nothing takes focus. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv-screens';
	import { link } from '../link.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import TvQr from '../qr/TvQr.svelte';
	import JoinAt from '../qr/JoinAt.svelte';
	import { onFrame } from '../frame';
	import { retryLine } from './offline';
	import { untrack } from 'svelte';
	import { tellScreen } from '../notices/said.svelte';

	let { tv }: { tv: TvSnapshot } = $props();

	let line = $state<HTMLElement>();
	// #4838: the countdown is shown, not read (it changes every second). TvApp's screen status line says the hero
	// and the line as it was on entry, then "Trying again now..." once per attempt; the seconds are never an event.
	// `$state`, so the entry line waits for the first write whichever effect runs first (set once, by `||=`).
	let opening = $state('');
	let trying: boolean | null = null;
	let tries = $state(0);
	$effect(() => {
		const el = line;
		if (!el) return;
		const at = link.retryAt;
		const write = () => {
			const words = retryLine(at, Date.now());
			el.textContent = words;
			opening ||= words;
			const now = words === t.tv.t16.retryNow;
			// A new attempt is the countdown reaching "now"; a screen that opens on "now" is the opening, not one.
			if (now && trying === false) tries++;
			trying = now;
		};
		untrack(write);
		// TVS-25: the countdown is the one frame.ts user here, at 1 Hz.
		return onFrame(write, { fps: 1 });
	});
	$effect(() => tellScreen(`T-16:${tries}`, tries ? t.tv.t16.retryNow : `${t.tv.t16.hero}. ${opening}`));
</script>

<div class="offline" data-offline>
	<div class="l">
		<Wifi class="icon" aria-hidden="true" />
		<h1 class="hero">{t.tv.t16.hero}</h1>
		<p class="retry">
			<span class="spin" aria-hidden="true"></span><span bind:this={line} data-retry-line aria-hidden="true"></span>
		</p>
		<p class="body">{t.tv.t16.stuck}</p>
	</div>
	<div class="r">
		<TvQr svg={tv.room.qrSvg} code={tv.room.code} size="tv-mid" />
		<p class="join"><JoinAt address={tv.room.address} /></p>
		<p class="code" data-tv-code={tv.room.code}>{t.tv.code(tv.room.code)}</p>
	</div>
</div>

<style>
	/* T-16 §3 at 960 × 540: the state 616 wide on the left, the QR column 200 on the right, 48 apart, centred. The
	   column grows to the join address, which never breaks (JoinAt): a long one with a 5-digit port can be wider than 200. */
	.offline {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(calc(100vw * 200 / 960), min-content);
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
	}
	/* §3: `text-tv-heading` 32 tabular caps, as T-13's code. */
	.code {
		font-size: var(--enc-font-size-tv960-heading);
		font-weight: var(--enc-font-weight-black);
		font-variant-numeric: tabular-nums;
		letter-spacing: var(--enc-font-tracking-caps);
	}
</style>
