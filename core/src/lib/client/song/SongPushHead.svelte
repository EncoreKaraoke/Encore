<!-- ENC-NGSR-004: the head of a page a song pushes (Save, Sing it with someone; search.md, the prototype's
  `.head[data-meta=song]`): the title as the page's heading, the artist under it. Until the title is known, `fallback`
  names the page. -->
<script lang="ts">
	let { song, fallback }: { song: { title: string; artist: string } | null; fallback: string } = $props();
</script>

<div class="song" data-region="push-song">
	<h1 tabindex="-1">{song?.title ?? fallback}</h1>
	{#if song?.artist}<p>{song.artist}</p>{/if}
</div>

<style>
	.song {
		min-width: 0;
	}
	h1 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
</style>
