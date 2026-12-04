<!-- ENC-TVF-001: the new TV at `/tv?ui=next` (src/hooks.ts): its own chunk beside the old /tv page, under the TV
  layout (tv.css). -->
<script lang="ts">
	import TvApp from '$lib/tv/TvApp.svelte';

	let { data } = $props();
</script>

<TvApp first={data.first} />
