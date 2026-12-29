<!-- ENC-NGSR-004: Sing it with someone, a page pushed from a song (the phone's song menu); on the canvas from every
  song menu, and `?turn=` from Your song, whose turn the ask goes on (ENC-NGW-008). -->
<script lang="ts">
	import { page } from '$app/state';
	import DuetPage from '$lib/client/duet/DuetPage.svelte';
</script>

{#key page.params.mediaId}<DuetPage
		id={page.params.mediaId ?? ''}
		turn={page.url.searchParams.get('turn') ?? undefined}
	/>{/key}
