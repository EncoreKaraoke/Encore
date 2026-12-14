<!-- SHARED TVS-17 row mode: a notice takes over the screen's own bottom row (Who's here, Then, Up next, the live line,
  …), the newest live one plus "+{n} more" for the others, so two never overlap. Each leaves at its own `expiresAt`:
  one hold on the TV's clock (TVS-25) wakes at the next expiry, and the server's next delta confirms. With no live
  notice it renders the screen's row (`children`). T-04's top mode is TopBand's. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '$lib/copy/en-tv';
	import type { TvNoticeView } from '$lib/party/types';
	import { tvClock } from '../rotation-clock';
	import { serverClock } from '../server-clock.svelte';
	import { nextExpiryIn } from '../stage/notices';
	import { noticeAt } from './queue';
	import NoticeSentence from './NoticeSentence.svelte';
	import { tellShown } from './said.svelte';

	let { notices, children }: { notices: readonly TvNoticeView[]; children?: Snippet } = $props();

	// Expiries are core's times, so they are read on core's clock (#5262).
	let clock = $state(0);
	$effect(() => {
		void clock;
		const ms = nextExpiryIn(notices, serverClock.now());
		if (ms === null) return;
		return tvClock.hold(ms, () => (clock = Date.now()));
	});
	const shown = $derived.by(() => {
		void clock;
		return noticeAt(notices, serverClock.now());
	});
	// Said by TvApp's notice status line, which is mounted all along (#4835); the row itself isn't a live region.
	$effect(() => tellShown(shown?.notice ?? null));
</script>

{#if shown}
	<!-- Each notice fades in over `ui` (320 ms, T-03 §5), by opacity on the compositor; reduced motion shows it at once. -->
	{#key shown.notice.id}
		<p class="row" data-region="notice">
			<NoticeSentence notice={shown.notice} size="md" />
			{#if shown.more}<span class="more">{t.tv.t02.more(shown.more)}</span>{/if}
		</p>
	{/key}
{:else}
	{@render children?.()}
{/if}

<style>
	/* A sentence is never broken (its chip sits in its words), so when it and "+{n} more" don't fit one line, "+{n}
	   more" goes under it rather than over it (#4447, TVS-36). */
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs) var(--enc-space-md);
		min-width: 0;
		margin: 0;
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-tv960-name);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-primary);
	}
	@media (prefers-reduced-motion: no-preference) {
		.row {
			animation: in var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
		}
	}
	@keyframes in {
		from {
			opacity: 0;
		}
	}
	.row > :global(.notice-sentence) {
		flex: none;
	}
	.more {
		flex: none;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-secondary);
	}
</style>
