<script lang="ts">
	import { page } from '$app/state';
	import { buildSections, parseFrameParams, sectionsFor, type SectionModule } from './registry';

	// One file per component, beside it (02 §7 file layout): adding `<Name>.gallery.svelte` adds its section.
	const modules = import.meta.glob<SectionModule>('/src/lib/**/*.gallery.svelte', { eager: true });
	const all = buildSections(modules);

	const params = $derived(parseFrameParams(page.url.searchParams));
	const shown = $derived(sectionsFor(all, params));

	// The same root attributes the app sets (AR-40, AR-44), so tokens and base.css see this frame's toggles.
	$effect(() => {
		const root = document.documentElement;
		root.setAttribute('data-phase', params.phase);
		if (params.text === 130) root.setAttribute('data-text', '130');
		else root.removeAttribute('data-text');
		if (params.reduceMotion) root.setAttribute('data-motion', 'reduce');
		else root.removeAttribute('data-motion');
	});
</script>

<main class="frame" data-frame={params.frame}>
	{#each shown as s (s.id)}
		<section id={s.id} class="section" data-section={s.id} data-pending={s.component ? undefined : ''}>
			<h2 class="title">{s.id} · {s.title}</h2>
			{#if s.component}
				<s.component />
			{:else}
				<p class="pending">Pending</p>
			{/if}
		</section>
	{/each}
</main>

<style>
	.frame {
		display: grid;
		gap: var(--enc-space-xl);
		padding: var(--enc-space-md);
	}
	.section {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.title {
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-secondary);
	}
	.pending {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-dim);
	}
</style>
