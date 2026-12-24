<script lang="ts">
	import { page } from '$app/state';
	import { buildSections, filesClaiming, parseFrameParams, sectionsFor, type SectionModule } from './registry';

	// One file per component, beside it (02 §7 file layout): adding `<Name>.gallery.svelte` adds its section.
	const modules = import.meta.glob<SectionModule>('/src/lib/**/*.gallery.svelte');
	// Their source text only, with no imports: a frame asked for one section loads just its file (#2898).
	const sources = import.meta.glob<string>('/src/lib/**/*.gallery.svelte', {
		query: '?raw',
		import: 'default',
		eager: true
	});

	const params = $derived(parseFrameParams(page.url.searchParams));
	// Keyed on the section alone, so a section's own navigation (NGF-003's push, its own query) keeps it mounted.
	const section = $derived(params.section);
	const loaded = $derived(load(section).then(buildSections));

	/** The asked-for section's file, or every file when none is asked for or none claims it (a pending section). */
	async function load(section: string | null): Promise<Record<string, SectionModule>> {
		const claimed = section ? filesClaiming(sources, section) : [];
		const wanted = Object.entries(modules).filter(([p]) => !claimed.length || claimed.includes(p));
		return Object.fromEntries(await Promise.all(wanted.map(async ([p, get]) => [p, await get()] as const)));
	}

	// The same root attributes the app sets (AR-40, AR-44), so tokens and base.css see this frame's toggles.
	$effect(() => {
		const root = document.documentElement;
		root.setAttribute('data-phase', params.phase);
		if (params.reduceMotion) root.setAttribute('data-motion', 'reduce');
		else root.removeAttribute('data-motion');
	});
</script>

<main class="frame" data-frame={params.frame}>
	{#await loaded then all}
		{#each sectionsFor(all, params) as s (s.id)}
			<section id={s.id} class="section" data-section={s.id} data-pending={s.component ? undefined : ''}>
				<h2 class="title">{s.id} · {s.title}</h2>
				{#if s.component}
					<s.component />
				{:else}
					<p class="pending">Pending</p>
				{/if}
			</section>
		{/each}
	{:catch error}
		<!-- A section file that fails to load (a syntax error, a bad import) says so, rather than an empty frame. -->
		<p class="load-error" role="alert" data-load-error>
			{params.section ?? 'Gallery'} failed to load: {error instanceof Error ? error.message : String(error)}
		</p>
	{/await}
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
	.load-error {
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-status-error-fg);
	}
</style>
