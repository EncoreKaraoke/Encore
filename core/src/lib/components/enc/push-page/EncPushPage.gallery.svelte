<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NGF-003', title: 'Pushed page', surfaces: ['app'] };
</script>

<script lang="ts">
	// ENC-NGF-003: a list taller than the frame whose rows push a song's page at the frame's own URL plus `push`, so the
	// move, Back, the kept scroll and the returned focus are real SvelteKit navigations. Songs are sample data.
	import { page } from '$app/state';
	import { backFromPush, pushPage, usePushMove } from '$lib/client/shell/push-move';
	import EncPushPage from './EncPushPage.svelte';

	usePushMove();

	const SONGS = [
		['Valerie', 'Amy Winehouse'],
		['Mr. Brightside', 'The Killers'],
		['Dancing Queen', 'ABBA'],
		['Total Eclipse of the Heart', 'Bonnie Tyler'],
		['Livin’ on a Prayer', 'Bon Jovi'],
		['I Will Survive', 'Gloria Gaynor'],
		['Africa', 'Toto'],
		['Zombie', 'The Cranberries'],
		['Jolene', 'Dolly Parton'],
		['Purple Rain', 'Prince'],
		['Toxic', 'Britney Spears'],
		['Dreams', 'Fleetwood Mac']
	].map(([title, artist], i) => ({ id: `p${i + 1}`, title: title!, artist: artist! }));

	/** This frame's URL with song `id` pushed, or with none. */
	const at = (id: string | null): string => {
		const rest = [...page.url.searchParams].filter(([k]) => k !== 'push');
		return `${page.url.pathname}?${new URLSearchParams(id ? [...rest, ['push', id]] : rest)}`;
	};
	function push(e: MouseEvent, id: string): void {
		e.preventDefault();
		void pushPage(at(id));
	}
	const pushed = $derived(SONGS.find((s) => s.id === page.url.searchParams.get('push')));
</script>

<div data-state="push">
	{#if pushed}
		<EncPushPage title={pushed.title} onback={() => backFromPush(at(null))}>
			<p>{pushed.artist}</p>
		</EncPushPage>
	{:else}
		<ul class="list">
			{#each SONGS as s (s.id)}
				<li>
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the frame's own path, from page.url -->
					<a href={at(s.id)} onclick={(e) => push(e, s.id)}>{s.title}<span>{s.artist}</span></a>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.list a {
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-height: var(--enc-size-action);
		padding-block: var(--enc-space-xs);
		color: var(--enc-color-text-primary);
		text-decoration: none;
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.list span {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
