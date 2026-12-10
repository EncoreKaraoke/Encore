<!-- A-19 Rooms (#2142, a P2 stub): the open room from the admin store (the snapshot's `room`), and Release host behind
  a confirm (D-02). Releasing is final on the server, so there is no Undo; the host takes it back from their phone. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import { adminRequest } from '$lib/admin/api';
	import { lockLine } from '$lib/admin/rooms';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { showCode } from '$lib/components/enc/qr/qr';

	const r = t.admin.rooms;
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });

	const room = $derived(s.room);
	const hostName = $derived(room?.hostName ?? '');

	async function release() {
		if (!room) return;
		const name = hostName;
		const res = await adminRequest(
			`/api/admin/rooms/${encodeURIComponent(room.id)}/release-host`,
			{ method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
			lost,
			'/admin/rooms'
		);
		if (!res.ok) {
			toast.fail(r.failed, { durationMs: 6000 });
			throw new Error('failed');
		}
		toast.info(r.released(name), { durationMs: 4000 });
	}
</script>

<AdminPage title={r.title} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	{#if s.ready}
		{#if room}
			<!-- Spaced as the TV, A-14 and A-16 show it (#5202). -->
			<SettingsGroup title={showCode(room.code)}>
				<SettingsRow label={r.people} control={{ kind: 'info', value: String(room.here) }} />
				<SettingsRow
					label={r.host}
					helper={room.host ? lockLine(room.host) : undefined}
					control={{ kind: 'info', value: room.host ? hostName : r.noHost }}
				/>
				{#if room.host}
					<SettingsRow
						label={r.release}
						disabledReason={s.offReason}
						control={{
							kind: 'destructive',
							confirm: {
								title: r.confirmTitle(hostName),
								body: r.confirmBody(showCode(room.code)),
								confirmLabel: r.release,
								onconfirm: release
							}
						}}
					/>
				{/if}
			</SettingsGroup>
			<p class="note">{r.note}</p>
		{:else}
			<p class="note">{r.none}</p>
		{/if}
	{/if}
</AdminPage>

<style>
	.note {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
