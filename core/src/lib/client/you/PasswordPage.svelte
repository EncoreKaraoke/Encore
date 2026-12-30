<!-- G-32 Password (D-34, DL-BLD-42, ENC-NGSET-011 `password`): a page under Account at `/you/account/password`. No
  login yet: a username and the new password twice, sent together, since a login is both. With one: Current password
  and the new one twice. Checked here first (8 or more, the two the same), then one same-origin `PUT /api/me/password`;
  the fields live only in this page, so leaving clears them. Never sent or kept offline. A phone that isn't kept has no
  password to set, so it lands on Account. -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { PASSWORD_MAX, PASSWORD_MIN, USERNAME_MAX, type MeView } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { pushSplit } from '$lib/client/shell/push/push-split';
	import { passwordProblem, refusalOf, usernameOf } from './password';
	import { hereAll } from '$lib/client/wide/here';

	const p = $derived(hereAll(t.you.password));
	const u = t.you.username;
	const ACCOUNT = '/you/account';

	const hasLogin = $derived(!!party.me?.hasLogin);
	const online = $derived(party.connection === 'online');

	// Back: to Account, the entry before when it is Account, else in this one's place.
	let fromAccount = false;
	afterNavigate((nav) => {
		fromAccount = nav.type !== 'enter' && nav.from?.url.pathname === ACCOUNT;
	});
	async function back(): Promise<void> {
		if (fromAccount && hasAppEntryBefore()) {
			const gone = new Promise((done) => addEventListener('popstate', () => setTimeout(done), { once: true }));
			history.back();
			await gone;
		} else await goto(resolve(ACCOUNT), { replaceState: true });
	}
	// In Profile's right pane (ENC-NGSET-015), under Account's row: the split brings the heading, Back and focus.
	const split = pushSplit();
	$effect(() => {
		if (split) split.title = t.join.login.password;
	});
	onMount(() => {
		if (!split) focusPageHeading();
	});
	// Only a kept phone has a password to set (Account dims the row until then).
	$effect(() => {
		if (party.me && !party.me.kept) void goto(resolve(ACCOUNT), { replaceState: true });
	});

	let username = $state('');
	let current = $state('');
	let pw1 = $state('');
	let pw2 = $state('');
	let saving = $state(false);
	/** The plate under the fields (§5), or the error beside one field. */
	let plate = $state<'short' | 'match' | 'rateLimited' | null>(null);
	let userError = $state<'invalid' | 'taken' | null>(null);
	let wrongCurrent = $state(false);
	let pw1El = $state<HTMLInputElement | null>(null);
	let userEl = $state<HTMLInputElement | null>(null);
	let currentEl = $state<HTMLInputElement | null>(null);

	const focus = async (el: HTMLInputElement | null) => (await tick(), el?.focus());
	async function showPlate(p: NonNullable<typeof plate>, el: HTMLInputElement | null): Promise<void> {
		plate = p;
		await focus(el);
		document.getElementById('pwPlate')?.scrollIntoView({ block: 'nearest' });
	}

	async function save(): Promise<void> {
		if (saving || !online) return;
		plate = null;
		userError = null;
		wrongCurrent = false;
		const had = hasLogin;
		const login = had ? null : usernameOf(username);
		if (!had && !login) {
			userError = 'invalid';
			return void focus(userEl);
		}
		const problem = passwordProblem(pw1, pw2);
		if (problem) return void showPlate(problem, pw1El);
		saving = true;
		const body = had ? { password: pw1, currentPassword: current } : { username: login, password: pw1 };
		const res = await api.put<MeView>('/api/me/password', body);
		saving = false;
		if (!res.ok) {
			const why = refusalOf(res.code);
			if (why === 'taken') {
				userError = 'taken';
				return void focus(userEl);
			}
			if (why === 'wrongPassword') {
				wrongCurrent = true;
				current = '';
				return void focus(currentEl);
			}
			if (why === 'rateLimited') void showPlate('rateLimited', null);
			else toast.fail(t.state.couldntSave);
			return;
		}
		party.applyDelta({ type: 'me.patch', patch: res.data });
		await back();
		// Set names the username just made, which is what logs in, not the display name (the #4980 ruling on G-32).
		toast.info(had ? p.doneChange : p.doneSet(res.data.username ?? login ?? ''), { icon: Check });
	}
</script>

<svelte:element this={split ? 'div' : 'main'} data-screen="G-32" class="g32" class:in-split={split}>
	{#if !split}
		<div class="top" data-region="page-header">
			<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={() => void back()}
				><Back aria-hidden="true" /></Button
			>
			<h1 tabindex="-1">{t.join.login.password}</h1>
		</div>
		<ScreenBanner />
	{/if}

	<form
		class="form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		{#if hasLogin}
			<div class="field">
				<Label for="pwC">{u.current}</Label>
				<Input
					id="pwC"
					variant="enc"
					type="password"
					autocomplete="current-password"
					maxlength={PASSWORD_MAX}
					bind:ref={currentEl}
					bind:value={current}
					aria-invalid={wrongCurrent || undefined}
					aria-describedby={wrongCurrent ? 'pwCErr' : undefined}
					readonly={saving}
				/>
				{#if wrongCurrent}<p id="pwCErr" class="inline-err">{u.wrongPassword}</p>{/if}
			</div>
		{:else}
			<div class="field" data-field="username">
				<div class="labrow">
					<Label for="un">{u.label}</Label>
					<!-- Read with the field, not as a live region: no announcement while typing or on leaving it. -->
					<span id="unCount" class="count">{u.count([...username].length)}</span>
				</div>
				<Input
					id="un"
					variant="enc"
					autocomplete="username"
					autocapitalize="none"
					spellcheck={false}
					maxlength={USERNAME_MAX}
					bind:ref={userEl}
					bind:value={username}
					aria-invalid={!!userError || undefined}
					aria-describedby={`${userError ? 'unErr' : 'unHint'} unCount`}
					readonly={saving}
					oninput={() => (userError = null)}
				/>
				{#if userError}
					<p id="unErr" class="inline-err">{userError === 'taken' ? u.taken : u.invalid}</p>
				{:else}
					<p id="unHint" class="help">{u.hint}</p>
				{/if}
			</div>
		{/if}
		<div class="field">
			<Label for="pw1">{t.join.login.newPassword}</Label>
			<Input
				id="pw1"
				variant="enc"
				type="password"
				autocomplete="new-password"
				maxlength={PASSWORD_MAX}
				bind:ref={pw1El}
				bind:value={pw1}
				aria-invalid={plate === 'short' || undefined}
				aria-describedby={plate ? 'pwH pwPlate' : 'pwH'}
				readonly={saving}
			/>
			<p id="pwH" class="help">{p.help(PASSWORD_MIN)}</p>
		</div>
		<div class="field">
			<Label for="pw2">{p.pw2}</Label>
			<Input
				id="pw2"
				variant="enc"
				type="password"
				autocomplete="new-password"
				enterkeyhint="done"
				maxlength={PASSWORD_MAX}
				bind:value={pw2}
				aria-invalid={plate === 'match' || undefined}
				readonly={saving}
			/>
		</div>
		{#if plate}
			<Alert id="pwPlate" variant="error" role="alert" data-plate="error"
				><AlertIcon aria-hidden="true" />
				{#if plate === 'short'}
					<AlertTitle>{p.shortTitle}</AlertTitle>
					<AlertDescription>{p.shortBody(PASSWORD_MIN)}</AlertDescription>
				{:else if plate === 'match'}
					<AlertTitle>{p.matchTitle}</AlertTitle>
					<AlertDescription>{p.matchBody}</AlertDescription>
				{:else}
					<AlertTitle>{t.errors.rate_limited}</AlertTitle>
				{/if}
			</Alert>
		{/if}
		<Button type="submit" block loading={saving} loadingLabel={t.state.saving} offline={!online}
			><Check aria-hidden="true" />{t.you.name.save}</Button
		>
	</form>
</svelte:element>

<style>
	.g32 {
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
	.form {
		display: grid;
		gap: var(--enc-space-base);
	}
	.form :global(#pwPlate) {
		scroll-margin-bottom: var(--enc-space-xs);
	}
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.labrow {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: var(--enc-space-sm);
	}
	/* The prototype's `.flab`: body size and line, bold (not Label's own smaller size). */
	.field :global(label) {
		font-size: var(--enc-font-size-phone-body);
		line-height: var(--enc-font-line-height-body);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	/* §3 and the prototype's `.field`: action-high fields at the title size (at least 16 px, so iOS doesn't zoom).
	  `.encore-field` outranks Input's own enc variant, which is a pill one tap high. */
	.field :global(input.encore-field) {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--enc-size-action);
		border-radius: var(--enc-radius-md);
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-semibold);
	}
	.help,
	.count {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.inline-err {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-status-error-fg);
	}
	/* Account's column: tablet centred, wide at the content column's left edge. */
	@media (width >= 37.5em) {
		.g32 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.g32 {
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-xl) * 2);
			margin-inline: 0;
			padding-inline: var(--enc-space-xl);
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	/* In Profile's right pane: the pane brings the gutters and width. */
	.g32.in-split {
		max-width: none;
		margin-inline: 0;
		padding: 0;
	}
</style>
