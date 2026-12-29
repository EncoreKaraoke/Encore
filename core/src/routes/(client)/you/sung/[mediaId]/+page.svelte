<!-- ENC-NGBE-004: one song you sang, pushed from Sung before. -->
<script lang="ts">
	import { page } from '$app/state';
	import SungSong from '$lib/client/you/SungSong.svelte';
</script>

{#key page.params.mediaId}<SungSong mediaId={page.params.mediaId ?? ''} />{/key}
