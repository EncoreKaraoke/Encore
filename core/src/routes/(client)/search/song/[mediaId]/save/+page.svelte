<!-- ENC-NGSR-004: Save to a playlist, a page pushed from a song (the phone's song menu); on the canvas, from
  every song menu (ENC-NGW-008). -->
<script lang="ts">
	import { page } from '$app/state';
	import SavePage from '$lib/client/playlists/SavePage.svelte';
</script>

{#key page.params.mediaId}<SavePage id={page.params.mediaId ?? ''} />{/key}
