<!-- G-07 See all. -->
<script lang="ts">
	import SeeAll from '$lib/client/discover/SeeAll.svelte';

	let { data } = $props();
</script>

<SeeAll shelf={data.shelf} f={data.f} first={data.first} loves={data.history} />
