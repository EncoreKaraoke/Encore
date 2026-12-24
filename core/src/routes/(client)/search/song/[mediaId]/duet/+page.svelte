<!-- ENC-NGSR-004: Sing it with someone, a page pushed from a song (the phone's song menu). Wide keeps the sheet. -->
<script lang="ts">
	import { page } from '$app/state';
	import DuetPage from '$lib/client/duet/DuetPage.svelte';
</script>

{#key page.params.mediaId}<DuetPage id={page.params.mediaId ?? ''} />{/key}
