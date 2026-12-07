<!-- A-11's two views, Songs and Lyrics reports, each its own route. The prototype's view chips carry an icon each and
  no pressed check. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import FilterChips from '$lib/components/enc/chips/FilterChips.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';

	let { value }: { value: 'songs' | 'reports' } = $props();
	const c = t.admin.library;
	const HREF = { songs: resolve('/admin/library'), reports: resolve('/admin/library/reports') };
</script>

<FilterChips
	label={c.viewLabel}
	value={value}
	options={[
		{ value: 'songs', label: c.view.songs, icon: Music },
		{ value: 'reports', label: c.view.reports(s.openReports), icon: Alert }
	]}
	onchange={(v) => void goto(v === 'reports' ? HREF.reports : HREF.songs)}
/>
