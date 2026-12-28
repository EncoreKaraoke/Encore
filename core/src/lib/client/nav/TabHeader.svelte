<!-- ENC-NGSH-001 TabHeader (shell.md §2, the prototype's `.head`, `.av`; AT-SH-01, AT-SH-02): a tab page's own header,
  its title, then the avatar top-right, which pushes Profile. On the canvas (from 37.5em) the top band carries the
  avatar, so it goes here; `quiet` keeps the title for screen readers only there too (Search, whose field is the
  band's). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import SingerBubble from '$lib/components/enc/singer/SingerBubble.svelte';
	import type { PersonView } from '$lib/party/types';

	/** `lead`: before the title, as the canvas's Back to Discover on You (#6090), which the phone doesn't draw.
	 *  `actions`: before the avatar, as the Room tab's ⚙ Room (ENC-NGRM-001).
	 *  `held`: until the room arrives, an unseen bubble holds the avatar's box, so `actions` don't move (p22). */
	let {
		title,
		quiet = false,
		lead,
		actions,
		held = null
	}: { title: string; quiet?: boolean; lead?: Snippet; actions?: Snippet; held?: PersonView | null } = $props();
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
</script>

<header class="tabhead" class:quiet={quiet} data-region="tab-head">
	<div class="start">
		{@render lead?.()}
		<h1 tabindex="-1">{title}</h1>
	</div>
	{@render actions?.()}
	{#if me}
		<a class="av" href={resolve('/profile')} data-push aria-label={t.nav.profile}><SingerBubble person={me} /></a>
	{:else if held}
		<span class="av held" aria-hidden="true"><SingerBubble person={held} /></span>
	{/if}
</header>

<style>
	.tabhead {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	.start {
		flex: 1;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	/* The page title (G-29's): the page around it gives the inset. */
	h1 {
		margin: 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
		overflow-wrap: anywhere;
		outline: none;
	}
	/* A tap wide and high around the bubble (DS-05). */
	.av {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		min-width: var(--enc-size-tap);
		min-height: var(--enc-size-tap);
		margin-inline-end: calc(-1 * var(--enc-space-2xs));
		border-radius: var(--enc-radius-pill);
		color: inherit;
		text-decoration: none;
	}
	.held {
		visibility: hidden;
	}
	@media (width >= 37.5em) {
		.av {
			display: none;
		}
		.quiet {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
	}
</style>
