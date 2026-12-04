<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'EmptyCard', title: 'EmptyCard', surfaces: ['app'] };
</script>

<script lang="ts">
	// EmptyCard (02 C16): with an icon, a sentence and an action, and the plainest one (a title alone).
	import { t } from '$lib/copy';
	import Button from '$lib/components/ui/button/button.svelte';
	import Music from '../icons/Music.svelte';
	import EmptyCard from './EmptyCard.svelte';
</script>

{#snippet find()}<Button>{t.playlist.page.emptyCta}</Button>{/snippet}

<div class="states">
	<div data-state="full">
		<EmptyCard icon={Music} title={t.playlist.page.emptyTitle} body={t.playlist.page.emptyBody} actions={find} />
	</div>
	<div data-state="title-only"><EmptyCard title={t.line.empty} /></div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-md);
	}
</style>
