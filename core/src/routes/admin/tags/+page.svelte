<!-- A-22 Tag songs (a P2 stub, admin.js vTags): the ready songs that carry tags, each with its moods and genres as
  chips, read only. Tagging by hand is the Later part. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';

	let { data } = $props();
	const a = t.admin.tags;
</script>

<AdminPage
	title={t.admin.shell.rows.tags}
	sub={a.sub}
	back={{ href: resolve('/admin/more'), label: t.admin.more.title }}
>
	{#snippet headExtra()}
		<Tag variant="info" label={a.later} />
	{/snippet}

	{#if data.songs.length}
		<ul data-region="admin-tags">
			{#each data.songs as song (song.id)}
				<li>
					<b>{song.title}</b>
					{#if song.artist}<small>{song.artist}</small>{/if}
					<span class="chips">
						{#each song.tags as tag (tag)}<Tag label={tag} />{/each}
					</span>
				</li>
			{/each}
		</ul>
		{#if data.more}<p class="more">{a.more(data.more)}</p>{/if}
	{:else}
		<EmptyCard title={a.none} />
	{/if}
</AdminPage>

<style>
	ul {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-raised);
	}
	li {
		display: grid;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-md) var(--enc-space-base);
		min-width: 0;
	}
	li + li {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	b,
	small {
		overflow-wrap: anywhere;
	}
	small,
	.more {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
		margin-top: var(--enc-space-2xs);
	}
	.more {
		margin: var(--enc-space-md) 0 0;
	}
</style>
