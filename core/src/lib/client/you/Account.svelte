<!-- G-31 Account (/you/account): whether this phone keeps you, and logging in elsewhere. The state plate (tonight
  only, kept, or with a login), then Keep me on this phone (on saves at once; off asks first, because forgetting
  deletes the person, DL-E-04), the password row (G-32's sheet, dimmed until kept, when a tap says why) and, with a login, Sign out
  other phones; then, kept, Log out on this phone and Delete your history, each asked in its row. Each write is D-34's and answers the whole MeView, applied in one go; none is queued offline. The
  password row opens G-32's sheet at `/you/account/password` (its Username sheet on the same URL); a cold load of that
  URL opens it over this page once the phone is known to be kept. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import DotLine from '$lib/components/enc/DotLine.svelte';
	import { afterNavigate, goto, pushState, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { MeView } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import { tapOffline } from '$lib/components/enc/disclosure/reason';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { pushSplit } from '$lib/client/shell/push/push-split';
	import { closeSheetTo, openPasswordSheet, openSheetCold } from '$lib/client/shell/history.svelte';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { here, hereAll } from '$lib/client/wide/here';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import { deleteHistory, logOut, refused } from './exits';

	/** `cold`: this is a cold load of `/you/account/password` (AR-32). */
	let { cold = false }: { cold?: boolean } = $props();
	// AT-W-29: "this device" on the canvas.
	const a = $derived(hereAll(t.you.account));
	const h = $derived(hereAll(t.you.home));
	const ACCOUNT = '/you/account';
	const YOU = '/you';

	const kept = $derived(!!party.me?.kept);
	const hasLogin = $derived(!!party.me?.hasLogin);
	const online = $derived(party.connection === 'online');

	// Back (§6): the entry before when it is /you or Profile (ENC-NGSET-011), else /you in this one's place.
	let fromYou = false;
	afterNavigate((nav) => {
		fromYou = nav.type !== 'enter' && [YOU, '/profile'].includes(nav.from?.url.pathname ?? '');
	});
	// In Profile's right pane (ENC-NGSET-015) the split brings the heading, Back and focus.
	const split = pushSplit();
	$effect(() => {
		if (split) split.title = a.title;
	});
	function back(): void {
		if (fromYou && hasAppEntryBefore()) history.back();
		else void goto(resolve(YOU), { replaceState: true });
	}
	onMount(() => {
		if (!split) focusPageHeading();
	});

	/** One D-34 write; its MeView is applied whole (DL-E-02). Throws so C13's row rolls back and says Couldn't save. */
	async function write(run: () => ReturnType<typeof api.post<MeView>>): Promise<void> {
		// §5: offline nothing is sent or queued; the row shows its error and the toast says why (S-01 §6's tapToast).
		if (!online) {
			tapOffline();
			throw new Error('offline');
		}
		const res = await run();
		if (!res.ok) {
			if (res.code === 'rate_limited') toast.fail(t.errors.rate_limited);
			throw new Error(res.code);
		}
		party.applyDelta({ type: 'me.patch', patch: res.data });
	}
	const setKeep = (on: boolean) =>
		write(() => (on ? api.post<MeView>('/api/me/keep') : api.delete<MeView>('/api/me/keep', {})));

	async function signOutOthers(): Promise<void> {
		const res = await api.delete<{ signedOut: number }>('/api/me/sessions/others', {});
		// A refusal's code goes to the confirm, which says Too many tries or Couldn't save.
		if (!res.ok) throw res;
		toast.info(a.signedOut, { icon: Check });
	}

	// G-32: the password sheet and its Username sheet, each loaded the first time it opens (AR-08).
	const passwordSheet = lazySheet('password', () => import('./PasswordSheet.svelte'));
	const usernameSheet = lazySheet('username', () => import('./UsernameSheet.svelte'));
	const sheet = $derived(kept ? page.state.sheet : undefined);
	// Back from the Username sheet (its Save, ×, or the browser's) lands on the row that opened it (#5369, nit 2).
	let lastSheet: string | undefined;
	let fromUsername = $state(false);
	$effect.pre(() => {
		fromUsername = lastSheet === 'username' && sheet === 'password';
		lastSheet = sheet;
	});
	$effect(() => {
		if (sheet === 'password') void passwordSheet.load();
		if (sheet === 'username') void usernameSheet.load();
	});

	/** G-32 opens as a shallow sheet over this page (AR-32). */
	async function openPassword(e: MouseEvent): Promise<void> {
		e.preventDefault();
		// Dimmed until kept: the row's tap says why then, and opens nothing.
		if (!kept || !(await passwordSheet.load())) return;
		openPasswordSheet();
	}
	// A cold `/you/account/password`: once the phone is known, the sheet opens in place when kept, else this is plain
	// G-31 at its own URL (§1's guard).
	let coldDone = false;
	$effect(() => {
		if (!cold || coldDone || !party.me) return;
		coldDone = true;
		if (party.me.kept) openSheetCold('password');
		else replaceState(resolve('/you/account'), {});
	});
	// §6: after Log out its group is gone, so the heading takes focus rather than the body (#4980).
	function afterExit(): void {
		if (!party.me?.kept) focusPageHeading();
	}
	// D-32 `?state=confirm-logout|confirm-delhist` (01 §7.1): the parity pairs open that ask on load, once its row can
	// be pressed (kept, and the socket up).
	const states = page.url.searchParams.get('state')?.split(',') ?? [];
	let opening = $state(['logout', 'delhist'].find((r) => states.includes(`confirm-${r}`)) ?? null);
	$effect(() => {
		if (!opening || !online || !kept) return;
		const row = document.querySelector<HTMLButtonElement>(
			`[data-region="account-exits"] [data-row="${opening}"] button`
		);
		if (!row) return;
		opening = null;
		row.click();
	});
	const closePassword = () => closeSheetTo(ACCOUNT);
	/** The Username sheet on the same URL, so Back returns to the password sheet. */
	async function openUsername(): Promise<void> {
		if (await usernameSheet.load()) pushState('', { sheet: 'username' });
	}
	const closeUsername = (): Promise<void> =>
		new Promise((done) => {
			addEventListener('popstate', () => setTimeout(done), { once: true });
			history.back();
		});
</script>

<svelte:element this={split ? 'div' : 'main'} data-screen="G-31" class="g31" class:in-split={split}>
	{#if !split}
		<div class="top" data-region="page-header">
			<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button
			>
			<h1 tabindex="-1">{a.title}</h1>
		</div>
		<ScreenBanner />
	{/if}

	<p class="plate" class:ok={kept} role="status" data-region="account-state">
		{#if kept}<Check aria-hidden="true" />{:else}<Info aria-hidden="true" />{/if}
		<span><DotLine text={hasLogin ? a.stateLogin : kept ? a.stateKept : a.stateTonight} /></span>
	</p>

	<div data-region="group-keep">
		<SettingsGroup title={a.groupKeep} level={2}>
			<SettingsRow
				label={a.keep}
				control={{
					kind: 'toggle',
					checked: kept,
					onchange: setKeep,
					confirmOff: {
						title: a.keepOffConfirm.title,
						body: a.keepOffConfirm.body,
						confirmLabel: a.keepOffConfirm.yes,
						icon: Close,
						danger: true,
						offline: !online
					}
				}}
			/>
			<SettingsRow
				label={hasLogin ? a.changePw : a.loginElsewhere}
				helper={hasLogin ? a.changePwHint : undefined}
				tapReason={kept ? undefined : a.keepFirst}
				control={{
					kind: 'navigate',
					href: '/you/account/password',
					onnavigate: (e: MouseEvent) => void openPassword(e)
				}}
			/>
			{#if hasLogin}
				<SettingsRow
					label={a.signOut}
					disabledReason={online ? undefined : t.state.conn.wait}
					control={{
						kind: 'destructive',
						confirm: {
							title: a.signOutConfirm.title,
							body: a.signOutConfirm.body,
							confirmLabel: a.signOutConfirm.yes,
							// S-06 §4, §8.1: a danger confirm with the user icon, as Log out's.
							icon: User,
							danger: true,
							offline: !online,
							onconfirm: signOutOthers
						}
					}}
				/>
			{/if}
		</SettingsGroup>
	</div>

	<!-- ENC-NGSET-011 (settings.md `account-logout`, `account-delete`, AT-SET-27): a kept phone's two, each asked in
	  its row (NG-069). D-35's routes are a kept phone's (403 otherwise). -->
	{#if kept}
		<fieldset class="contents" disabled={!online} data-region="account-exits">
			<SettingsGroup flat>
				<div data-row="logout">
					<SettingsConfirmRow
						plain
						label={h.logout}
						question={here(t.confirm.logout.title)}
						keep={t.state.cancel}
						act={t.confirm.logout.yes}
						onconfirm={() => logOut().then(afterExit, refused)}
					/>
				</div>
				<div data-row="delhist">
					<SettingsConfirmRow
						label={h.delhist}
						question={t.confirm.delhist.title}
						keep={t.state.cancel}
						act={t.confirm.inRow.delhistAct}
						onconfirm={() => deleteHistory().catch(refused)}
					/>
				</div>
			</SettingsGroup>
		</fieldset>
	{/if}

	{#if passwordSheet.component && sheet === 'password'}
		<passwordSheet.component
			onclose={closePassword}
			onusername={() => void openUsername()}
			fromUsername={fromUsername}
		/>
	{/if}
	{#if usernameSheet.component && sheet === 'username'}<usernameSheet.component onclose={closeUsername} />{/if}
</svelte:element>

<style>
	.g31 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	.contents {
		display: contents;
	}
	/* settings.md `.rows`: a hairline over each row and none under the last. */
	.g31 :global(.setgrp.flat .setcard) {
		border-bottom: none;
	}
	/* §3: one sentence. Not kept is the dashed hint; kept is the ok plate. */
	.plate {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-line) dashed var(--enc-color-border-strong);
		border-radius: var(--enc-radius-sm);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.plate :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-add);
	}
	.plate.ok {
		padding: var(--enc-space-md);
		border-style: solid;
		border-color: var(--enc-color-status-ok-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-ok-plate);
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-primary);
	}
	.plate.ok :global(svg) {
		color: var(--enc-color-status-ok-fg);
	}
	/* Tablet: the settings column, 1.8 phones of content plus this page's own gutters, centred. Wide: at the content
	   column's left edge. */
	@media (width >= 37.5em) {
		.g31 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.g31 {
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-xl) * 2);
			margin-inline: 0;
			padding-inline: var(--enc-space-xl);
		}
		/* The title at display size, as the prototype's `.scr>.bd>.top>h2.big`. */
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	/* In Profile's right pane: the pane brings the gutters and width. */
	.g31.in-split {
		max-width: none;
		margin-inline: 0;
		padding: 0;
	}
</style>
