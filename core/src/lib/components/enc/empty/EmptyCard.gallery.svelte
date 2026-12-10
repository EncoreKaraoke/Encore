<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'EmptyCard', title: 'EmptyCard', surfaces: ['app'] };
</script>

<script lang="ts">
	// EmptyCard (02 C16) as its screens draw it: G-06's no match with its crate chips, G-07's empty See all with Search
	// and Back, and the plainest one (a title alone). The crate names are sample data, not copy.
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import Host from '../icons/Host.svelte';
	import Music from '../icons/Music.svelte';
	import EmptyCard from './EmptyCard.svelte';

	const crates = [
		{ id: 'belters', name: 'Belters' },
		{ id: 'duets', name: 'Duets' },
		{ id: 'slow-ones', name: 'Slow ones' }
	];
</script>

{#snippet chips()}
	<ul class="chips">
		{#each crates as c (c.id)}
			<li><a class="chip" href="#{c.id}"><Host aria-hidden="true" />{c.name}</a></li>
		{/each}
	</ul>
{/snippet}
{#snippet seeAll()}
	<Button variant="primary" size="tap" href="#search">{t.browse.empty.search}</Button>
	<Button variant="quiet" size="tap">{t.browse.empty.back}</Button>
{/snippet}

<div class="states">
	<div data-state="no-match">
		<EmptyCard title={t.search.empty.title('Zzyzx')} body={t.search.empty.body} actions={chips} />
	</div>
	<div data-state="see-all-empty">
		<EmptyCard icon={Music} title={t.browse.empty.title} actions={seeAll} />
	</div>
	<div data-state="title-only"><EmptyCard title={t.line.empty} /></div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-md);
	}
	/* Search's no-match chips (G-06), as Search.svelte draws them. */
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-semibold);
		font-size: var(--enc-font-size-phone-small);
		text-decoration: none;
	}
	.chip :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
</style>
