<!-- G-34 Your night. A fixture room's `?state=loading` shows S-04's story card under the page's title row; a load
  that failed (not a 404) is S-02's line there (#5368). -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import YourNight from '$lib/client/you/YourNight.svelte';

	let { data } = $props();
</script>

<YourNight night={data.night} loading={data.held} tonight={page.params.id === 'tonight'} onretry={invalidateAll} />
