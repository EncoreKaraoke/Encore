<!-- Lean §3.6a.4: an invite's expiry shown as live state, a ticking m:ss chip, not a sentence (C-25 host invite, G-28
  duet invite). It only shows the time: at 0:00 it stops and calls `onexpire`, and declines nothing, since core
  expires invites itself (realtime/duet-expiry.ts). -->
<script lang="ts" module>
	import { formatClock } from '$lib/clock';

	/** Time left as m:ss, rounded up, so it reads 0:00 only once the time is truly up. */
	export const leftLabel = (expiresAt: number, now: number): string =>
		formatClock(Math.ceil(Math.max(0, expiresAt - now) / 1000));
</script>

<script lang="ts">
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';

	interface Props {
		/** Epoch ms the invite expires at, from core. */
		expiresAt: number;
		/** The timer's name from the m:ss left ("Expires in 1:30"). */
		label: (left: string) => string;
		onexpire?: () => void;
	}
	let { expiresAt, label, onexpire }: Props = $props();

	let now = $state(Date.now());
	const left = $derived(leftLabel(expiresAt, now));

	$effect(() => {
		const at = expiresAt;
		now = Date.now();
		if (at <= now) return;
		const id = setInterval(() => {
			now = Date.now();
			if (now < at) return;
			clearInterval(id);
			onexpire?.();
		}, 1000);
		return () => clearInterval(id);
	});
</script>

<!-- Tabular figures, so the chip doesn't twitch each second. -->
<span class="cd" role="timer" aria-label={label(left)}><Tag variant="info" icon={Clock} label={left} /></span>

<style>
	.cd {
		display: inline-flex;
		font-variant-numeric: tabular-nums;
	}
</style>
