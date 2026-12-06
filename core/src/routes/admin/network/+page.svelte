<!-- A-14 Network and joining (#2092): the address on the TV's QR (`GET`/`PUT /api/admin/network`), whether phones can
  reach it (the box's own check and this browser's), whether it's https, and how guests join, with a new room code
  behind a confirm (`POST /api/admin/rooms/{id}/code`). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import type { NetworkInfo } from '$lib/contract/admin-http';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { browserReaches, joinLink } from '$lib/admin/network';
	import { clockOf } from '$lib/admin/worker';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import StatusChip from '$lib/admin/parts/StatusChip.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import QrBlock from '$lib/components/enc/qr/QrBlock.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import { useEncUi } from '$lib/design/ui';

	useEncUi();

	const n = t.admin.network;
	const here = '/admin/network';
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	let info = $state<NetworkInfo | null>(null);
	let failed = $state(false);
	let checking = $state(false);
	/** This browser's own answer: checked on open and by Check again. Only it gets the "this browser" lines. */
	let mine = $state<{ ok: boolean; at: string } | null>(null);

	const off = $derived(s.offReason);
	const hidden = $derived(s.hidden.find((h) => h.checkId === 'join'));
	const split = $derived(mine && !mine.ok && info?.lastCheck?.ok === true);
	// One address is no choice: the QR card carries it, and the radios show only when there's more than one.
	const choosing = $derived((info?.options.length ?? 0) > 1);

	async function load() {
		failed = false;
		const res = await call<NetworkInfo>('/api/admin/network');
		if (res.ok) info = res.data;
		else failed = true;
	}
	onMount(async () => {
		await load();
		// Offline, the browser can't reach anything: its answer would be about itself, not the box.
		if (!off) void checkAgain();
	});

	/** `asked`: the button, not the check on open or after a pick, so only it toasts the pass. */
	async function checkAgain(asked = false) {
		if (!info) return;
		checking = true;
		const [box, ok] = await Promise.all([
			call<NonNullable<NetworkInfo['lastCheck']>>('/api/admin/network/check', { method: 'POST' }),
			browserReaches(info.joinOrigin)
		]);
		checking = false;
		if (box.ok) info = { ...info, lastCheck: box.data };
		mine = { ok, at: new Date().toISOString() };
		if (asked && ok && box.ok && box.data.ok) toast.info(n.reach.ok, { durationMs: 4000 });
	}

	/** Pick a join address; Undo puts the old one back (D-46: a second PUT). */
	async function pick(origin: string, undoable = true) {
		const before = info?.joinOrigin;
		const res = await call<NetworkInfo>('/api/admin/network', {
			method: 'PUT',
			body: JSON.stringify({ joinOrigin: origin })
		});
		if (!res.ok) {
			toast.fail(n.failed, { durationMs: 6000 });
			throw new Error('refused');
		}
		info = res.data;
		// Phones now use the new address: this browser checks that one.
		mine = null;
		void checkAgain();
		if (!undoable || !before) return;
		toast.action(n.address.saved, {
			durationMs: 10_000,
			label: t.admin.library.undo,
			onaction: () => void pick(before, false).catch(() => {})
		});
	}

	async function newCode() {
		const room = s.room;
		if (!room) return;
		const res = await call<{ code: string }>(`/api/admin/rooms/${encodeURIComponent(room.id)}/code`, {
			method: 'POST'
		});
		if (!res.ok) {
			toast.fail(n.failed, { durationMs: 6000 });
			throw new Error('refused');
		}
		toast.info(n.newCode.done(res.data.code), { durationMs: 4000 });
	}

	const kindLabel = (k: NetworkInfo['options'][number]['kind']) => n.address[k];
</script>

<AdminPage title={n.title} sub={n.sub} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	{#if failed}
		<p role="alert">{n.loadFailed} · <Button variant="link" onclick={() => void load()}>{n.retry}</Button></p>
	{:else if info}
		<ul class="checks">
			<li>
				<!-- No chip until this browser's answer: the busy button says "Checking…" once. -->
				{#if mine}
					<StatusChip kind={mine.ok ? 'ok' : 'no'} text={mine.ok ? n.reach.ok : n.reach.no} />
					<small>
						{mine.ok ? n.reach.okLine(clockOf(mine.at)) : n.reach.noLine(info.joinOrigin)}
						{#if split}{n.reach.split}{/if}
					</small>
				{/if}
				<Button
					variant="secondary"
					loading={checking}
					loadingLabel={n.checking}
					disabled={checking || Boolean(off)}
					disabledReason={off}
					onclick={() => void checkAgain(true)}>{n.check}</Button
				>
			</li>
			<li>
				<StatusChip kind={info.https ? 'ok' : 'warn'} text={info.https ? n.https.ok : n.https.http} />
				<small>{info.https ? n.https.okLine : n.https.httpLine}</small>
				{#if hidden && !info.https}<small class="hid">{n.hiddenBy(hidden.byName, hidden.role)}</small>{/if}
			</li>
		</ul>

		{#if choosing}
			<SettingsGroup title={n.address.title} radiogroup={n.address.title}>
				{#each info.options as o (o.origin)}
					<SettingsRow
						label={o.origin}
						helper={kindLabel(o.kind)}
						disabledReason={off}
						control={{
							kind: 'radio',
							group: 'join',
							checked: info.joinOrigin === o.origin,
							onchange: () => pick(o.origin)
						}}
					/>
				{/each}
			</SettingsGroup>
		{/if}
	{/if}

	<SettingsGroup title={n.join.title}>
		{#if !info || s.room}
			<div class="qr">
				{#if info && s.room}
					<QrBlock
						url={joinLink(info.joinOrigin, s.room.code)}
						code={s.room.code}
						address={choosing ? '' : info.joinOrigin}
						state="default"
					/>
				{:else}
					<QrBlock url="" code="" address="" state="loading" />
				{/if}
			</div>
		{/if}
		<SettingsRow
			label={n.newCode.row}
			disabledReason={off ?? (s.room ? undefined : n.join.noRoom)}
			control={{
				kind: 'destructive',
				plain: true,
				confirm: {
					title: n.newCode.title,
					body: n.newCode.body,
					confirmLabel: n.newCode.yes,
					danger: true,
					onconfirm: newCode
				}
			}}
		/>
	</SettingsGroup>
</AdminPage>

<style>
	.checks {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.checks li {
		display: grid;
		gap: var(--enc-space-2xs);
		justify-items: start;
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.checks small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.checks .hid {
		font-weight: var(--enc-font-weight-semibold);
	}
	.qr {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
	}
</style>
