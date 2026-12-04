<script lang="ts">
	import '../../screens.css';
	import { setContext, untrack } from 'svelte';
	import { browser } from '$app/environment';
	import { LINK_KEY, oneShot, takeLinkKey } from '$lib/admin/link-key';

	let { data, children } = $props();

	// ADM-SH-14: the first admin script to run, at component init, so the log link's key leaves the address bar before
	// any request this page makes. Signed in it is dropped and nothing is sent; signed out A-04 takes it once.
	const linkKey = browser ? takeLinkKey(location, history) : null;
	setContext(LINK_KEY, oneShot(untrack(() => data.admin.signedIn) ? null : linkKey));
</script>

<div class="app-shell">
	{@render children()}
</div>
