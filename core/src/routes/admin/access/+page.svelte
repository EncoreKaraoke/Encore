<!-- A-20 Admin access (#2098): this browser's session, every admin session, and the key: Sign out, Sign out everywhere,
  Use my login, the Admin link (AdminLinkRow) and Make a new admin key. Nothing here is optimistic (ADM-SH-20). -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy/en-admin';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Key from '$lib/components/enc/icons/Key.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import AdminLinkRow from '$lib/admin/parts/AdminLinkRow.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Button } from '$lib/components/ui/button';
	import { SEP } from '$lib/copy/sep';
	import { toast } from '$lib/components/enc/toast/toast';
	import type { PageProps } from './$types';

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

	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	// A fixture build's box (the parity pairs, as A-17's): only when the real core has none of its own, no minted key and
	// no login on this browser, does the page show the prototype's.
	let fx = $state<import('$lib/admin/fixtures').AccessFixture | null>(null);
	const v = $derived(fx ? { ...fx, until: s.session?.until ?? fx.until } : data);
	// #3812: the link and a new key are the key session's alone; a login admin is refused both.
	const keyOnly = $derived(v.via === 'login' ? a.key.keyOnly : undefined);

	let open = $state<number | null>(null);
	// The confirm names this device (#5202): a touch screen is a phone, anything else a laptop.
	let device = $state<'phone' | 'laptop'>('laptop');
	let useLogin = $state(untrack(() => data.me?.admin ?? false));
	// A new key resets the link row to masked.
	let keyMade = $state(0);
	onMount(async () => {
		device = matchMedia('(pointer: coarse)').matches ? 'phone' : 'laptop';
		if (fixturesBuilt && data.fixed && !data.me && page.url.searchParams.has('at')) {
			const { accessFixture } = await import('$lib/admin/fixtures');
			fx = accessFixture(s.session?.until ?? data.until);
			useLogin = fx.me.admin;
			return void (open = fx.open);
		}
		loadCount();
	});
	// DL-BLD-310: a failed count says so with Try again, not a skeleton that never ends.
	let countFailed = $state(false);
	function loadCount(): void {
		countFailed = false;
		void call<{ open: number }>('/api/admin/sessions/count').then((r) =>
			r.ok ? (open = r.data.open) : (countFailed = true)
		);
	}

	// The top bar's date (ADM-SH-04), as the prototype writes it.
	const until = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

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
		loadCount();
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
		const name = v.me!.name;
		const said = on ? power.on(name) : power.stopped;
		if (!undoable) return void toast.info(said, { durationMs: 6000 });
		toast.action(said, {
			durationMs: 5_000,
			label: t.admin.library.undo,
			onaction: () => void setUseLogin(!on, false).catch(() => {})
		});
	}
</script>

<AdminPage title={a.title} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	<div class="groups">
		<SettingsGroup title={a.browser.title}>
			{#if v.via === 'login' && v.me}
				<SettingsRow label={a.browser.viaLogin(v.me.name)} icon={User} control={{ kind: 'info', value: '' }} />
				<!-- D-30: the session IS the login, so there's nothing to sign out here; You logs the phone out. -->
				<SettingsRow
					label={a.browser.stopLogin}
					helper={a.browser.stopLoginHelp}
					icon={Back}
					control={{ kind: 'navigate', href: resolve('/you') }}
				/>
			{:else}
				<SettingsRow
					label={a.browser.signedIn}
					helper={v.until ? a.browser.until(until(v.until)) : undefined}
					icon={Lock}
					control={{ kind: 'info', value: '' }}
				/>
				<SettingsRow
					label={a.browser.signOut}
					icon={Back}
					disabledReason={off}
					control={{ kind: 'action', onselect: signOut }}
				/>
			{/if}
			{#if v.me}
				{@const name = v.me.name}
				<SettingsRow
					label={a.useLogin.label}
					icon={User}
					disabledReason={off ?? (!useLogin && v.via === 'login' ? power.needsKey : undefined)}
					control={{
						kind: 'toggle',
						checked: useLogin,
						onchange: (on) => setUseLogin(on),
						confirmOn: {
							title: power.title(name),
							body: power.body(name),
							bullets: [...power.grants],
							footnote: power.signsOut,
							confirmLabel: power.yes(name)
						},
						confirmOff: { title: power.stopTitle, body: power.stopBody, confirmLabel: power.stopYes, danger: true }
					}}
				/>
			{/if}
		</SettingsGroup>

		<SettingsGroup title={a.all.title}>
			{#if countFailed}
				<p class="sk" role="alert">
					{t.admin.common.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={loadCount}
						>{t.admin.common.retry}</Button
					>
				</p>
			{:else if open === null}
				<div class="sk" aria-hidden="true"><Skeleton variant="line-short" /></div>
			{:else}
				<SettingsRow label={a.all.open(open)} icon={People} control={{ kind: 'info', value: '' }} />
			{/if}
			<SettingsRow
				label={a.all.everywhere}
				helper={a.all.everywhereHelp}
				icon={Close}
				disabledReason={off}
				control={{
					kind: 'destructive',
					confirm: {
						title: a.everywhere.title,
						body: v.via === 'login' ? a.everywhere.bodyLogin : a.everywhere.body(open, device),
						confirmLabel: a.everywhere.yes,
						danger: true,
						onconfirm: signOutEverywhere
					}
				}}
			/>
		</SettingsGroup>

		<SettingsGroup title={a.key.title}>
			{#key keyMade}
				<AdminLinkRow masked={v.masked} fixed={v.fixed} fetchLink={fetchLink} disabledReason={off ?? keyOnly} />
			{/key}
			<SettingsRow
				label={a.key.newKey}
				icon={Restart}
				disabledReason={off ?? (v.fixed ? a.key.newKeyFixed : keyOnly)}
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
			<SettingsRow label={a.help.row} icon={Key} control={{ kind: 'navigate', href: resolve('/admin/key') }} />
		</SettingsGroup>
	</div>
</AdminPage>

<style>
	/* The prototype's groups sit straight in its `.page`, so they are its `xl` apart. */
	.groups {
		display: grid;
		gap: var(--enc-space-xl);
	}
	.sk {
		padding: var(--enc-space-sm) var(--enc-space-base);
	}
</style>
