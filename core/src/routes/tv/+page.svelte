<!-- ENC-TVF-001, ENC-TVC-090: the TV at `/tv`, under the TV layout (lib/tv/next.css). -->
<script lang="ts">
	import TvApp from '$lib/tv/TvApp.svelte';

	let { data } = $props();
</script>

<TvApp first={data.first} />
