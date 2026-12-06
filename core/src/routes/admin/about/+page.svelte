<!-- A-21 About this box (#2143, a P2 stub): the version and the env-only settings, read only, each value naming the
  env var that sets it (admin.js vAbout). The admin key shows only whether it is fixed. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';

	let { data } = $props();
	const a = t.admin.about;
	const b = $derived(data.about);
	const rows = $derived<[string, string, string?][]>([
		[a.version, b.version],
		[a.listens, b.listens, 'HOST, PORT'],
		[a.join, b.join ?? a.notSet, 'ENCORE_PUBLIC_ORIGIN'],
		[a.data, b.data, 'DATA_DIR'],
		[a.media, b.media, 'MEDIA_DIR'],
		[a.adminKey, b.keyFixed ? a.set : a.keyNotSet, 'ENCORE_ADMIN_TOKEN'],
		[a.cap, b.capGb === null ? a.notSet : a.gb(b.capGb), 'ENCORE_MEDIA_MAX_GB']
	]);
</script>

<AdminPage title={a.title} sub={a.sub} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	<SettingsGroup>
		<dl data-region="admin-about">
			{#each rows as [label, value, env] (label)}
				<div>
					<dt>{label}</dt>
					<dd>{value}{env ? ` (${env})` : ''}</dd>
				</div>
			{/each}
		</dl>
	</SettingsGroup>
</AdminPage>

<style>
	dl {
		display: grid;
		gap: var(--enc-space-md);
		margin: 0;
		padding: var(--enc-space-base);
	}
	dt {
		font-weight: var(--enc-font-weight-bold);
	}
	dd {
		margin: var(--enc-space-2xs) 0 0;
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
</style>
