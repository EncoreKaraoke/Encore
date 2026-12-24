<!-- ENC-NGNOW-005: Your song, pushed from your own row in the line. -->
<script lang="ts">
	import { page } from '$app/state';
	import YourSongPage from '$lib/client/now/YourSongPage.svelte';
</script>

{#key page.params.turnId}<YourSongPage turnId={page.params.turnId ?? ''} />{/key}
