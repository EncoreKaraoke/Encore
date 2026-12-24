<!-- TvReacts tiers 3-4 (NEW-08, AT-TV-16): the song's running count, "x48", bottom right under the lyrics at lyric size,
  in the dominant kind's colour. It steps as each once-a-second count lands; no animation, so it reads the same under
  reduced motion (AT-TV-18). Its label is text ("48 cheers"); the icon is aria-hidden. -->
<script lang="ts">
	import { t } from '$lib/copy/en-tv';
	import { ICON } from './icons';
	import type { TierView } from './tiers';

	let { n, kind, emoji }: { n: number; kind: TierView['dominant']; emoji?: string } = $props();

	const Icon = $derived(kind === 'emoji' ? null : ICON[kind]);
</script>

<p class="tally k-{kind}" role="img" aria-label={t.tv.cheer.tallyLabel(n)} data-tv-tally={n}>
	<span class="i" aria-hidden="true"
		>{#if Icon}<Icon />{:else}<span class="emoji">{emoji ?? ''}</span>{/if}</span
	><b aria-hidden="true">{t.tv.cheer.tally(n)}</b>
</p>

<style>
	.tally {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		margin: 0;
		font: var(--enc-font-weight-bold) var(--enc-font-size-tv960-lyric) / 1 var(--enc-font-family-sign);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.i {
		display: inline-flex;
		inline-size: 2.4rem;
		block-size: 2.4rem;
	}
	.i :global(svg) {
		inline-size: 100%;
		block-size: 100%;
	}
	.emoji {
		display: flex;
		align-items: center;
		justify-content: center;
		inline-size: 100%;
		font-size: calc(2.4rem * 0.8);
		line-height: 1;
	}
	b {
		color: var(--enc-color-text-primary);
	}
	.k-clap {
		color: var(--enc-color-accent-cheer);
	}
	.k-love {
		color: var(--enc-color-accent-primary);
	}
	.k-fire {
		color: var(--enc-color-status-warn-fg);
	}
	.k-star {
		color: var(--enc-color-accent-add);
	}
	.k-again {
		color: var(--enc-color-singer-5);
	}
	.k-emoji {
		color: var(--enc-color-accent-cheer);
	}
</style>
