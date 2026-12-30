<!-- G-31 Account (/you/account, ENC-NGSET-011): Keep me on this phone (on saves at once; off asks in its row,
  because forgetting deletes the person, DL-E-04); with a login, Username edited in its row with the current password;
  Password (G-32's page, dimmed until kept, when a tap says why) and, with a login, Sign out other phones, asked in its
  row; then, kept, Log out on this phone and Delete your history, each asked in its row. Each write is D-34's and
  answers the whole MeView, applied in one go; none is queued offline. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { USERNAME_MAX, type MeView } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SettingsFieldRow from '$lib/components/enc/settings/SettingsFieldRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { tapOffline } from '$lib/components/enc/disclosure/reason';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { pushSplit } from '$lib/client/shell/push/push-split';
	import { here, hereAll } from '$lib/client/wide/here';
	import { deleteHistory, logOut, refused } from './exits';
	import { refusalOf, usernameOf } from './password';

	// AT-W-29: "this device" on the canvas.
	const a = $derived(hereAll(t.you.account));
	const h = $derived(hereAll(t.you.home));
	const u = t.you.username;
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

	/** One D-34 write; its MeView is applied whole (DL-E-02). A refusal is toasted, then thrown so the row stays. */
	async function write(run: () => ReturnType<typeof api.post<MeView>>): Promise<void> {
		// §5: offline nothing is sent or queued; the toast says why (S-01 §6's tapToast).
		if (!online) {
			tapOffline();
			throw new Error('offline');
		}
		const res = await run();
		if (!res.ok) {
			refused(res);
			throw new Error(res.code);
		}
		party.applyDelta({ type: 'me.patch', patch: res.data });
	}
	const quiet = () => {};
	const keepOn = () => write(() => api.post<MeView>('/api/me/keep')).catch(quiet);
	const forget = () => write(() => api.delete<MeView>('/api/me/keep', {})).then(afterExit, quiet);

	/** Never sent offline; a refusal says Too many tries or Couldn't save, as Log out's. */
	async function signOutOthers(): Promise<void> {
		if (!online) return void tapOffline();
		const res = await api.delete<{ signedOut: number }>('/api/me/sessions/others', {});
		if (!res.ok) return refused(res);
		toast.info(a.signedOut, { icon: Check });
	}

	/** Username, in its row: the new name and the current password, one `PUT /api/me/password` (DL-BLD-42). */
	async function saveUsername(raw: string, currentPassword: string): Promise<void | { line: string; proof?: boolean }> {
		const username = usernameOf(raw);
		if (!username) return { line: u.invalid };
		if (!online) return { line: t.state.conn.tapToast };
		const res = await api.put<MeView>('/api/me/password', { username, currentPassword });
		if (!res.ok) {
			const why = refusalOf(res.code);
			if (why === 'taken') return { line: u.taken };
			if (why === 'wrongPassword') return { line: u.wrongPassword, proof: true };
			return { line: why === 'rateLimited' ? t.errors.rate_limited : t.state.couldntSave };
		}
		party.applyDelta({ type: 'me.patch', patch: res.data });
		toast.info(u.done, { icon: Check });
	}

	// §6: after Log out or Forget the kept rows are gone, so the heading takes focus rather than the body (#4980).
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

	<div data-region="account-rows">
		<SettingsGroup flat>
			<div data-row="keep">
				<SettingsConfirmRow
					label={a.keep}
					question={a.keepOffConfirm.title}
					keep={t.state.cancel}
					act={a.keepOffConfirm.yes}
					toggle={{ on: kept, onon: keepOn }}
					offline={!online}
					onconfirm={forget}
				/>
			</div>
			{#if hasLogin}
				<div data-row="username">
					<SettingsFieldRow
						label={u.label}
						value={party.me?.username ?? ''}
						button={t.you.name.save}
						maxlength={USERNAME_MAX}
						proof={u.current}
						onsave={saveUsername}
					/>
				</div>
			{/if}
			<div data-row="password">
				<SettingsRow
					label={t.join.login.password}
					tapReason={kept ? undefined : a.keepFirst}
					control={{ kind: 'navigate', href: '/you/account/password', value: hasLogin ? a.pwSet : undefined }}
				/>
			</div>
			{#if hasLogin}
				<div data-row="signout">
					<SettingsConfirmRow
						plain
						label={a.signOut}
						question={a.signOutConfirm.title}
						keep={t.state.cancel}
						act={a.signOutConfirm.yes}
						offline={!online}
						onconfirm={signOutOthers}
					/>
				</div>
			{/if}
		</SettingsGroup>
	</div>

	<!-- ENC-NGSET-011 (settings.md `account-logout`, `account-delete`, AT-SET-27): a kept phone's two, each asked in
	  its row (NG-069). D-35's routes are a kept phone's (403 otherwise). -->
	{#if kept}
		<div class="contents" data-region="account-exits">
			<SettingsGroup flat>
				<div data-row="logout">
					<SettingsConfirmRow
						plain
						label={h.logout}
						question={here(t.confirm.logout.title)}
						keep={t.state.cancel}
						act={t.confirm.logout.yes}
						offline={!online}
						onconfirm={() => logOut().then(afterExit, refused)}
					/>
				</div>
				<div data-row="delhist">
					<SettingsConfirmRow
						label={h.delhist}
						question={t.confirm.delhist.title}
						keep={t.state.cancel}
						act={t.confirm.inRow.delhistAct}
						offline={!online}
						onconfirm={() => deleteHistory().catch(refused)}
					/>
				</div>
			</SettingsGroup>
		</div>
	{/if}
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
	/* settings.md `account`: hairlines only between rows, and every row's label in body weight. */
	.g31 :global(.setgrp.flat .setcard) {
		border-bottom: none;
	}
	.g31 :global(.setgrp.flat .setcard > :first-child) {
		border-top: none;
	}
	.g31 [data-row='password'] :global(.tx b) {
		font-weight: inherit;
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
