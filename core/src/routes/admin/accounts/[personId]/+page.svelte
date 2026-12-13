<!-- A-18 Account (#2097): one saved account under its Singer chip. Sign-in (sign out the phones, a one-time reset
  code shown once and never kept), Admin power (on asks first, R4B-01; off for your own login asks too) and Tidy up
  (merge, delete). Nothing is optimistic (ADM-SH-20): each confirm waits on the server; power, merge and delete Undo,
  except power off for your own login or from a login session, whose Undo would need the key.
  shortcut: the merge picker lists the first 50 accounts (A-17's first page); page it when a box keeps more. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import type { AccountDetail, AccountRow } from '$lib/contract/admin-http';
	import type { PersonView } from '$lib/party/types';
	import type { ApiResult } from '$lib/party/api';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { agoText } from '$lib/admin/parts/ago';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import Key from '$lib/components/enc/icons/Key.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';
	import { ACCOUNTS_CHANGED } from '$lib/admin/accounts';

	let { data } = $props();
	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	const a = t.admin.account;
	const p = a.power;
	// DL-BLD-301: a 5 s Undo, except a merge's or delete's, which lasts the server's own window.
	const UNDO_MS = 5_000;

	const id = $derived(page.params.personId ?? '');
	const self = $derived(resolve('/admin/accounts/[personId]', { personId: id }));
	const api = $derived(`/api/admin/accounts/${encodeURIComponent(id)}`);
	// ADM-SH-13: the href is expiredSignInHref's, built from this same-origin page; Back skips the dead page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, self);

	let acc = $state<AccountDetail | null>(null);
	let gone = $state(false);
	let failed = $state(false);
	let now = $state(Date.now());

	async function load(): Promise<void> {
		failed = false;
		const res = await call<AccountDetail>(api);
		now = Date.now();
		if (res.ok) return void ((acc = res.data), (gone = false));
		if (res.code !== 'not_found') return void (failed = true);
		// A fixture build's box (the parity pairs, AT-11): the real core never saw the prototype's accounts.
		if (fixturesBuilt) {
			const { accountsFixture } = await import('$lib/admin/fixtures');
			const f = accountsFixture(now, page.url.searchParams.get('at')).find((x) => x.personId === id);
			if (f) return void (acc = f);
		}
		acc = null;
		gone = true;
	}
	onMount(() => void load());

	const name = $derived(acc?.name ?? '');
	const off = $derived(s.offReason);
	const person = $derived<PersonView | null>(
		acc && {
			id: acc.personId,
			name: acc.name,
			firstName: acc.name,
			slot: acc.slot,
			here: false,
			away: false,
			isHost: acc.isHostNow,
			joinedAt: acc.lastSeen,
			sungTonight: 0
		}
	);

	/** A refusal, said in a toast (§5). A `409 stale` reads the account again, then says whether it is being merged or
	 *  deleted or just changed (DL-BLD-309). */
	function refused(res: ApiResult<unknown>, said: string): void {
		if (res.ok) return;
		// A 409 for a person with no login (reset code, admin power) is its own case, not a pending merge or delete.
		if (res.code === 'stale' && 'detail' in res && res.detail?.login === 'none') {
			toast.fail(a.noLogin(name), { durationMs: 4000 });
			void load();
		} else if (res.code === 'stale')
			void load().then(() => acc && !failed && toast.info(acc?.pending ? a.busy : a.changed, { durationMs: 4000 }));
		else if (res.code === 'not_found') gone = true;
		else toast.fail(said, { durationMs: 4000 });
	}

	async function signOutPhones(): Promise<void> {
		const res = await call<{ signedOut: number }>(`${api}/sign-out-phones`, { method: 'POST' });
		if (!res.ok) return refused(res, a.failed.phones);
		if (acc) acc = { ...acc, phones: 0 };
		toast.info(a.toast.phonesOut(name), { durationMs: 4000 });
	}

	// The one-time code: in this component's state alone, gone from it and the DOM at Done (§7, AT-06).
	let code = $state<string | null>(null);
	async function resetCode(): Promise<void> {
		const res = await call<{ code: string; expiresAt: string }>(`${api}/reset-code`, { method: 'POST' });
		if (!res.ok) return refused(res, a.failed.reset);
		code = res.data.code;
	}

	/** Turns admin power on or off; a refusal throws, so the switch stays where it was. */
	async function setAdmin(on: boolean, undoable = true): Promise<void> {
		const res = await call<{ admin: boolean; signedOutPhones: number }>(`${api}/admin`, {
			method: 'PUT',
			body: JSON.stringify({ on })
		});
		if (!res.ok) {
			if (res.code === 'forbidden') toast.fail(p.needsKey, { durationMs: 6000 });
			else refused(res, a.failed.power);
			throw new Error(res.code);
		}
		const was = acc;
		if (was) acc = { ...was, admin: res.data.admin, phones: Math.max(0, was.phones - res.data.signedOutPhones) };
		const said = on ? p.on(name) : was?.isMe ? p.stopped : p.off(name);
		// No Undo for your own power off (it was confirmed), nor for any power off from a login session: putting power
		// back needs the key (#4901).
		if (!undoable || (!on && (was?.isMe || data.via !== 'key'))) return void (undoable && toast.info(said));
		toast.action(said, {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: () => void setAdmin(!on, false).catch(() => {})
		});
	}

	/** After a merge or delete: back to A-17, whose Undo puts the account back and has A-17 read its list again. */
	async function leave(said: string, { undo, undoMs }: { undo: string; undoMs: number }): Promise<void> {
		// Read before leaving: the Undo runs after this page is gone, and a derived read then warns derived_inert (#5202).
		const [from, list] = [api, resolve('/admin/accounts')];
		await goto(list, { replaceState: true });
		toast.action(said, {
			durationMs: undoMs,
			label: t.admin.library.undo,
			onaction: async () => {
				const res = await adminRequest(
					`${from}/undo`,
					{ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ undo }) },
					lost,
					list
				);
				if (res.ok) window.dispatchEvent(new Event(ACCOUNTS_CHANGED));
				else toast.fail(t.admin.common.undoFailed, { durationMs: 4000 });
			}
		});
	}

	async function remove(): Promise<void> {
		const res = await call<{ undo: string; undoMs: number }>(api, { method: 'DELETE' });
		if (!res.ok) return refused(res, a.failed.del);
		await leave(a.toast.deleted(name), res.data);
	}

	// Merge: `?merge` is the picker over this page (AR-32), so Back closes it; then the confirm.
	const picking = $derived(page.url.searchParams.has('merge') && acc !== null);
	let others = $state<AccountRow[] | null>(null);
	// A failed read says so, and Try again clears it to read again (#5286).
	let othersFailed = $state(false);
	let into = $state<AccountRow | null>(null);
	$effect(() => {
		if (!picking || others || othersFailed) return;
		void call<{ items: AccountRow[] }>('/api/admin/accounts').then((res) => {
			if (res.ok) others = res.data.items.filter((r) => r.personId !== id);
			else othersFailed = true;
		});
	});
	const closePicker = () => goto(self, { replaceState: true, noScroll: true, keepFocus: true });
	async function merge(): Promise<void> {
		const o = into;
		if (!o) return;
		const res = await call<{ undo: string; undoMs: number }>(`${api}/merge`, {
			method: 'POST',
			body: JSON.stringify({ into: o.personId })
		});
		into = null;
		// #4529: merging an admin login needs the key's own session.
		if (!res.ok && res.code === 'forbidden') return void toast.fail(p.needsKey, { durationMs: 6000 });
		if (!res.ok) return refused(res, a.failed.merge);
		await leave(a.toast.merged(o.name), res.data);
	}
	// The repository's merge: `into`'s login wins and this one's goes; with none, this login moves to `into` (#4901).
	const mergeLoses = $derived(Boolean(acc?.admin && into?.hasPassword && !into.admin));
	const mergeMoves = $derived(Boolean(acc?.admin && into && !into.hasPassword));
	const mergeLine = $derived(
		mergeLoses ? a.merge.losesAdmin(name) : mergeMoves && into ? a.merge.movesAdmin(into.name) : ''
	);
	const mergeBody = $derived(acc && into ? [a.merge.body(into.name), mergeLine].filter(Boolean).join(' ') : '');
	// §11: removing the box's only admin login is allowed, and the confirm says Admin then needs the key.
	const lastLogin = $derived(Boolean(acc?.lastAdminLogin));
	const delNote = $derived(
		[lastLogin ? a.lastAdminLogin : '', acc?.isMe ? a.selfDelete : ''].filter(Boolean).join(' ') || undefined
	);
</script>

{#if gone}
	<AdminPage title={a.title} sub={a.gone} back={{ href: resolve('/admin/accounts'), label: t.admin.accounts.title }}>
		<Button variant="secondary" href={resolve('/admin/accounts')}>{a.backTo}</Button>
	</AdminPage>
{:else if !acc}
	<AdminPage title={a.title} back={{ href: resolve('/admin/accounts'), label: t.admin.accounts.title }}>
		{#if failed}
			<p role="alert">
				{t.admin.accounts.loadError}
				<Button variant="quiet" size="mini" onclick={() => void load()}>{t.admin.accounts.retry}</Button>
			</p>
		{:else}
			<div class="loading" aria-busy="true">
				{#each { length: 3 }, i (i)}<Skeleton class="sk" />{/each}
			</div>
		{/if}
	</AdminPage>
{:else}
	<AdminPage
		title={name}
		sub={a.sub(acc.phones, acc.hasPassword, acc.nightsKept, agoText(acc.lastSeen, now))}
		back={{ href: resolve('/admin/accounts'), label: t.admin.accounts.title }}
	>
		{#snippet headExtra()}
			{#if person}<SingerChip person={person} size="md" />{/if}
		{/snippet}

		<SettingsGroup title={a.signIn.title}>
			<SettingsRow
				icon={Wifi}
				label={a.signIn.phones(name)}
				disabledReason={off ?? (acc.phones === 0 ? a.noPhones : undefined)}
				control={{
					kind: 'destructive',
					plain: true,
					confirm: {
						title: a.phonesConfirm.title(name),
						body: a.phonesConfirm.body(name),
						confirmLabel: a.phonesConfirm.yes,
						danger: true,
						offline: Boolean(off),
						onconfirm: signOutPhones
					}
				}}
			/>
			<SettingsRow
				icon={Key}
				label={a.signIn.reset}
				disabledReason={off ?? (acc.hasPassword ? undefined : a.noPassword)}
				control={{
					kind: 'destructive',
					plain: true,
					confirm: {
						title: a.resetConfirm.title(name),
						body: a.resetConfirm.body,
						confirmLabel: a.resetConfirm.yes,
						danger: true,
						offline: Boolean(off),
						onconfirm: resetCode
					}
				}}
			/>
		</SettingsGroup>

		<SettingsGroup title={p.group} footnote={acc.isHostNow ? p.hostNow(name) : undefined}>
			<SettingsRow
				icon={Lock}
				label={p.row}
				disabledReason={off ??
					(!acc.hasPassword ? a.noLogin(name) : !acc.admin && data.via !== 'key' ? p.needsKey : undefined)}
				control={{
					kind: 'toggle',
					checked: acc.admin,
					onchange: setAdmin,
					confirmOn: {
						title: p.title(name),
						body: p.body(name),
						bullets: [...p.grants],
						footnote: p.signsOut,
						confirmLabel: p.yes(name),
						offline: Boolean(off)
					},
					confirmOff: acc.isMe
						? {
								title: p.stopTitle,
								body: p.stopBody,
								confirmLabel: p.stopYes,
								danger: true,
								offline: Boolean(off)
							}
						: undefined
				}}
			/>
		</SettingsGroup>

		<SettingsGroup title={a.tidy.title}>
			<SettingsRow
				icon={People}
				label={a.tidy.merge}
				disabledReason={off ?? (acc.admin && data.via !== 'key' ? p.needsKey : undefined)}
				control={{ kind: 'navigate', href: `${self}?merge` }}
			/>
			<SettingsRow
				icon={Close}
				label={a.tidy.delete}
				disabledReason={off}
				control={{
					kind: 'destructive',
					confirm: {
						title: a.del.title(name),
						body: a.del.body,
						footnote: delNote,
						confirmLabel: a.del.yes,
						danger: true,
						offline: Boolean(off),
						onconfirm: remove
					}
				}}
			/>
		</SettingsGroup>
	</AdminPage>

	<ResponsiveSheet open={picking} title={a.merge.pick(name)} onclose={() => void closePicker()}>
		{#if others}
			<SettingsGroup radiogroup={a.merge.pick(name)}>
				{#each others as o (o.personId)}
					<SettingsRow
						label={o.name}
						helper={a.merge.nights(o.nightsKept)}
						disabledReason={o.admin && data.via !== 'key' ? p.needsKey : undefined}
						control={{
							kind: 'radio',
							checked: false,
							group: a.merge.pick(name),
							onchange: async () => {
								await closePicker();
								into = o;
							}
						}}
					/>
				{/each}
			</SettingsGroup>
		{:else if othersFailed}
			<p role="alert">
				{t.admin.accounts.loadError}
				<Button variant="quiet" size="mini" onclick={() => (othersFailed = false)}>{t.admin.accounts.retry}</Button>
			</p>
		{:else}
			<Skeleton class="sk" />
		{/if}
	</ResponsiveSheet>

	<Confirm
		open={into !== null}
		title={into ? a.merge.title(name, into.name) : ''}
		body={mergeBody}
		footnote={lastLogin && mergeLoses ? a.lastAdminLogin : undefined}
		confirmLabel={a.merge.yes}
		danger
		offline={Boolean(off)}
		oncancel={() => (into = null)}
		onconfirm={merge}
	/>

	<ResponsiveSheet open={code !== null} title={a.code.title(name)} onclose={() => (code = null)}>
		<p>{a.code.line}</p>
		{#if code}<p class="code" data-region="reset-code">{code}</p>{/if}
		{#snippet footer()}
			<Button block onclick={() => (code = null)}>{a.code.done}</Button>
		{/snippet}
	</ResponsiveSheet>
{/if}

<style>
	.loading {
		display: grid;
		gap: var(--enc-space-base);
	}
	:global(.sk) {
		height: var(--enc-size-row);
	}
	.code {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-title);
		color: var(--enc-color-text-primary);
	}
</style>
