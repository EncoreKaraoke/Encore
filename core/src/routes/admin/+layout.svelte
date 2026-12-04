<script lang="ts">
	import '../../screens.css';
	import { onMount } from 'svelte';

	let { children } = $props();

	// The boot log's Admin link lands here (D-03). Signed out, the server sends it on to /host with the fragment intact;
	// signed in, the key is not needed, so it leaves the address bar and history at once.
	onMount(() => {
		if (new URLSearchParams(location.hash.slice(1)).has('k'))
			history.replaceState(history.state, '', location.pathname + location.search);
	});
</script>

<div class="app-shell">
	{@render children()}
</div>
