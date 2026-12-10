<!-- T-15 Copy: shut out (screens/tv/T-15): this screen was taken out of the party, or too many screens are open. Hands
  off: the fix is on a phone, Room > Screens (R4C-18), so there is no button, no QR, corner, host chip or notice. One
  centred column: the screen icon, the hero and the body. When the screen's status is `ok` again, TvApp shows its
  role's screen. Nothing moves and nothing takes focus. -->
<script lang="ts">
	import type { TvSnapshot } from '$lib/contract';
	import { t } from '$lib/copy/en-tv-screens';
	import Screen from '$lib/components/enc/icons/Screen.svelte';
	import { tvViews } from '../views';

	let { tv }: { tv: TvSnapshot } = $props();

	const many = $derived(tv.screen.status === 'too-many');
	// R4C-15: always a person's own name, never "the host"; whoever took it out stays named after they left.
	const views = tvViews(() => tv);
	const by = $derived(views.person(tv.screen.removedBy?.singerId)?.firstName ?? '');
	// The sentence around the name, so the name alone is isolated (§12: RTL and emoji names).
	const NAME = '{name}';
	const [before, after] = t.tv.t15.removed.body(NAME).split(NAME) as [string, string];
</script>

<div class="shut-out" data-shut-out={tv.screen.status}>
	<Screen class="icon" aria-hidden="true" />
	<h1 class="hero">{many ? t.tv.t15.tooMany.hero : t.tv.t15.removed.hero}</h1>
	<p class="body">
		{#if many}{t.tv.t15.tooMany.body(tv.screen.limit)}{:else}{before}<bdi data-by>{by}</bdi>{after}{/if}
	</p>
</div>

<style>
	/* T-15 §3: one centred column, 16 apart, the body at most 44ch. */
	.shut-out {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-base);
		block-size: 100%;
		text-align: center;
		--icon: var(--enc-color-text-secondary);
	}
	[data-shut-out='too-many'] {
		--icon: var(--enc-color-status-warn-fg);
	}
	.shut-out :global(.icon) {
		flex: none;
		inline-size: 4rem;
		block-size: 4rem;
		color: var(--icon);
	}
	.hero {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
		font-size: var(--enc-font-size-tv960-lyric);
		line-height: var(--enc-font-line-height-tight);
		overflow-wrap: anywhere;
		text-wrap: balance;
	}
	.body {
		max-inline-size: 44ch;
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-tv960-body);
		overflow-wrap: anywhere;
		/* At 1.3 the 44ch line broke one word onto a line of its own; balanced, the lines come out even. */
		text-wrap: balance;
	}
</style>
