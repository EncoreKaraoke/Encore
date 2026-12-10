<!-- G-34 Your night. A fixture room's `?state=loading` shows S-04's story card; a load that failed (not a 404) is
  S-02's line under the page's title row (#5368). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import YourNight from '$lib/client/you/YourNight.svelte';

	let { data } = $props();
</script>

<Loading pending={data.held} label={t.state.loading.night} shape="story">
	<YourNight night={data.night} tonight={page.params.id === 'tonight'} onretry={invalidateAll} />
</Loading>
