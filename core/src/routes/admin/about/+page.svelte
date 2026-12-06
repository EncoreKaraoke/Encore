<!-- A-21 About this box (#2143, a P2 stub): the version and the env-only settings, read only, each row naming the env
  var that sets it. The admin key shows only whether it is fixed. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';

	let { data } = $props();
	const a = t.admin.about;
	const b = $derived(data.about);
	const env = (value: string) => ({ kind: 'info' as const, value });
</script>

<AdminPage title={a.title} sub={a.sub} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	<div data-region="admin-about">
		<SettingsGroup>
			<SettingsRow label={a.version} control={env(b.version)} />
			<SettingsRow label={a.listens} helper={b.listens} control={env('HOST, PORT')} />
			<SettingsRow label={a.join} helper={b.join ?? a.notSet} control={env('ENCORE_PUBLIC_ORIGIN')} />
			<SettingsRow label={a.data} helper={b.data} control={env('DATA_DIR')} />
			<SettingsRow label={a.media} helper={b.media} control={env('MEDIA_DIR')} />
			<SettingsRow label={a.adminKey} helper={b.keyFixed ? a.set : a.notSet} control={env('ENCORE_ADMIN_TOKEN')} />
		</SettingsGroup>
	</div>
</AdminPage>
