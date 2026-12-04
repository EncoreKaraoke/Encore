<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'C4', title: 'Browse tile', surfaces: ['app'] };
</script>

<script lang="ts">
	// Every C4 state (02 C4): links in the four rotating colours, featured, a 24-character name that wraps, a
	// pressed and an unpressed choice, and a disabled choice whose caption says why. Sample data, not UI copy.
	import Host from '../icons/Host.svelte';
	import Star from '../icons/Star.svelte';
	import BrowseTile from './BrowseTile.svelte';

	const COLOURS = ['cheer', 'primary', 'add', 'late'] as const;
	const links = [
		{ label: 'Belters', caption: '7 ready · Featured', icon: Star },
		{ label: 'Duets', caption: '8 ready', icon: Host },
		{ label: 'Warm-up', caption: '5 ready', icon: Host },
		{ label: 'Last call, slow and sad!', caption: '4 ready', icon: Host }
	];
	const choices = [
		{ id: 'belters', label: 'Belters', caption: '7 songs' },
		{ id: 'duets', label: 'Duets', caption: '8 songs' },
		{ id: 'quiet', label: 'Quiet ones', caption: 'Needs 3 ready songs', disabled: true }
	];
	let featured = $state('belters');
</script>

<div class="grid" data-state="links">
	{#each links as l, i (l.label)}
		<BrowseTile href="#C4" label={l.label} caption={l.caption} icon={l.icon} colour={COLOURS[i % 4]!} />
	{/each}
</div>
<div class="grid" data-state="choices">
	{#each choices as c, i (c.id)}
		<BrowseTile
			label={c.label}
			caption={c.caption}
			icon={featured === c.id ? Star : Host}
			colour={COLOURS[i % 4]!}
			pressed={featured === c.id}
			disabled={c.disabled}
			onclick={() => (featured = c.id)}
		/>
	{/each}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-tile-rail) * 1.1)), 1fr));
		gap: var(--enc-space-sm);
	}
	@media (max-width: 20em) {
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
