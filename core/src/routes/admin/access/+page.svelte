<!-- A-20 Admin access (#2098): this browser's session, every admin session, and the key: Sign out, Sign out everywhere,
  Use my login, the Admin link (AdminLinkRow) and Make a new admin key. Nothing here is optimistic (ADM-SH-20). -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import AdminLinkRow from '$lib/admin/parts/AdminLinkRow.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';
	import { useEncUi } from '$lib/design/ui';
	import type { PageProps } from './$types';

	useEncUi();

	let { data }: PageProps = $props();
	const a = t.admin.access;
	const power = t.admin.account.power;
	const here = '/admin/access';
	const signIn = '/admin/sign-in';
	// The href is expiredSignInHref's, or A-04's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const leave = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, leave, here);
	const off = $derived(s.offReason);

	let open = $state<number | null>(null);
	let useLogin = $state(untrack(() => data.me?.admin ?? false));
	// A new key resets the link row to masked.
	let keyMade = $state(0);
	// The confirm names this device; matchMedia is client-only, so it's read on mount, never on the server.
	let device = $state<string>(t.admin.device.phone);
	onMount(() => {
		if (matchMedia('(width >= 64em)').matches) device = t.admin.device.laptop;
		void call<{ open: number }>('/api/admin/sessions/count').then((r) => r.ok && (open = r.data.open));
	});

	const until = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

	/** Ends a session on purpose: the server's 4401 close of this page's socket then can't race this page to A-04's
	 *  "You were signed out" (ADM-SH-13 is for a session that ran out). */
	async function end(path: string) {
		const expired = s.onExpired;
		s.onExpired = null;
		const r = await call(path, { method: 'DELETE' });
		if (!r.ok) {
			s.onExpired = expired;
			// The 4401 came while the hook was off (the session ended, the reply was lost): it fires once, on the change.
			if (s.expired) expired?.();
		}
		return r;
	}
	async function signOut(): Promise<void> {
		const r = await end('/api/admin/session');
		if (!r.ok) return void toast.fail(a.failed);
		toast.info(a.signedOut);
		leave(signIn);
	}
	async function signOutEverywhere(): Promise<void> {
		const r = await end('/api/admin/sessions');
		if (!r.ok) return void toast.fail(a.failed);
		toast.info(a.everywhere.done, { durationMs: 6000 });
		leave(signIn);
	}
	async function newKey(): Promise<void> {
		const r = await call('/api/admin/key/rotate', { method: 'POST' });
		if (!r.ok) return void toast.fail(a.failed);
		keyMade++;
		void call<{ open: number }>('/api/admin/sessions/count').then((c) => c.ok && (open = c.data.open));
		toast.info(a.newKeyConfirm.done, { durationMs: 6000 });
	}
	/** The full link, for Show and Copy only: never kept here. */
	async function fetchLink(): Promise<string | null> {
		const r = await call<{ link?: string }>('/api/admin/link', { cache: 'no-store' });
		return r.ok ? (r.data.link ?? null) : null;
	}
	/** D-30's PUT; a refusal throws, so the switch rolls back (C-SET-01). Undo puts it back as it was. */
	async function setUseLogin(on: boolean, undoable = true): Promise<void> {
		const r = await call('/api/admin/session/login', { method: 'PUT', body: JSON.stringify({ use: on }) });
		if (!r.ok) {
			toast.fail(power.failed, { durationMs: 6000 });
			throw new Error('refused');
		}
		useLogin = on;
		const name = data.me!.name;
		const said = on ? power.on(name) : power.stopped;
		if (!undoable) return void toast.info(said, { durationMs: 6000 });
		toast.action(said, {
			durationMs: 6000,
			label: t.admin.library.undo,
			onaction: () => void setUseLogin(!on, false).catch(() => {})
		});
	}
</script>

<AdminPage title={a.title} sub={a.sub} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	<div class="groups">
		<SettingsGroup title={a.browser.title}>
			{#if data.via === 'login' && data.me}
				<SettingsRow
					label={a.browser.viaLogin(data.me.name)}
					helper={a.browser.viaLoginHelp}
					control={{ kind: 'info', value: '' }}
				/>
				<!-- D-30: the session IS the login, so there's nothing to sign out here; You logs the phone out. -->
				<SettingsRow
					label={a.browser.stopLogin}
					helper={a.browser.stopLoginHelp}
					control={{ kind: 'navigate', href: resolve('/you') }}
				/>
			{:else}
				<SettingsRow
					label={a.browser.signedIn}
					helper={data.until ? a.browser.until(until(data.until)) : undefined}
					control={{ kind: 'info', value: '' }}
				/>
				<SettingsRow
					label={a.browser.signOut}
					helper={a.browser.signOutHelp}
					disabledReason={off}
					control={{ kind: 'action', onselect: signOut }}
				/>
			{/if}
			{#if data.me}
				{@const name = data.me.name}
				<SettingsRow
					label={a.useLogin.label}
					helper={a.useLogin.help(name)}
					disabledReason={off ?? (!useLogin && data.via === 'login' ? power.needsKey : undefined)}
					control={{
						kind: 'toggle',
						checked: useLogin,
						onchange: (on) => setUseLogin(on),
						confirmOn: {
							title: power.title(name),
							body: power.body(name),
							bullets: [...power.grants],
							footnote: `${power.hostNote} ${power.signsOut}`,
							confirmLabel: power.yes(name)
						},
						confirmOff: { title: power.stopTitle, body: power.stopBody, confirmLabel: power.stopYes, danger: true }
					}}
				/>
			{/if}
		</SettingsGroup>

		<SettingsGroup title={a.all.title} footnote={a.all.note}>
			{#if open === null}
				<div class="sk" aria-hidden="true"><Skeleton class="h-4 w-48" /></div>
			{:else}
				<SettingsRow label={a.all.open(open)} helper={a.all.openHelp} control={{ kind: 'info', value: '' }} />
			{/if}
			<SettingsRow
				label={a.all.everywhere}
				helper={a.all.everywhereHelp}
				disabledReason={off}
				control={{
					kind: 'destructive',
					confirm: {
						title: a.everywhere.title,
						body: a.everywhere.body(open ?? 1, device),
						confirmLabel: a.everywhere.yes,
						danger: true,
						onconfirm: signOutEverywhere
					}
				}}
			/>
		</SettingsGroup>

		<SettingsGroup title={a.key.title}>
			{#key keyMade}
				<AdminLinkRow masked={data.masked} fixed={data.fixed} fetchLink={fetchLink} disabledReason={off} />
			{/key}
			<SettingsRow
				label={a.key.newKey}
				helper={a.key.newKeyHelp}
				disabledReason={off ?? (data.fixed ? a.key.newKeyFixed : undefined)}
				control={{
					kind: 'destructive',
					confirm: {
						title: a.newKeyConfirm.title,
						body: a.newKeyConfirm.body,
						confirmLabel: a.newKeyConfirm.yes,
						danger: true,
						onconfirm: newKey
					}
				}}
			/>
		</SettingsGroup>

		<SettingsGroup title={a.help.title}>
			<SettingsRow
				label={a.help.row}
				helper={a.help.rowHelp}
				control={{ kind: 'navigate', href: resolve('/admin/key') }}
			/>
		</SettingsGroup>
	</div>
</AdminPage>

<style>
	.groups {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.sk {
		padding: var(--enc-space-sm) var(--enc-space-base);
	}
</style>
