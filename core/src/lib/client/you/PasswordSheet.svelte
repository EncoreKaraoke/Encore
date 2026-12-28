<!-- G-32 Set or change password (D-34, DL-BLD-42): a sheet over G-31 at `/you/account/password`. No login yet: a
  username and the password twice, sent together, since a login is both. With one: the Username row (its own sheet),
  then Current password and the new one twice. Checked here first (8 or more, the two the same), then one same-origin
  `PUT /api/me/password`; the fields live only in this sheet, so closing clears them. Never sent or kept offline.
  shortcut: tablet and wide are phase 5's; the parity pairs run once the parity harness joins a phone. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { PASSWORD_MAX, PASSWORD_MIN, USERNAME_MAX, type MeView } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { passwordProblem, refusalOf, usernameOf } from './password';
	import { hereAll } from '$lib/client/wide/here';

	let {
		onclose,
		onusername,
		fromUsername = false
	}: { onclose: () => Promise<void>; onusername: () => void; fromUsername?: boolean } = $props();
	let userRow = $state<HTMLElement | null>(null);
	const initialFocus = () => (fromUsername ? userRow?.querySelector<HTMLElement>('a, button') : null);
	const p = $derived(hereAll(t.you.password));
	const u = t.you.username;

	// Fixed for the sheet's life: a set that succeeds closes it.
	const hasLogin = !!party.me?.hasLogin;
	const name = party.me?.name ?? '';
	const online = $derived(party.connection === 'online');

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
	/** The plate is drawn under the fields: on a short screen it'd sit under the footer, so it is brought into view (#5362). */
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
		const login = hasLogin ? null : usernameOf(username);
		if (!hasLogin && !login) {
			userError = 'invalid';
			return void focus(userEl);
		}
		const problem = passwordProblem(pw1, pw2);
		if (problem) return void showPlate(problem, pw1El);
		saving = true;
		const body = hasLogin ? { password: pw1, currentPassword: current } : { username: login, password: pw1 };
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
		await onclose();
		// Set names the username just made, which is what logs in, not the display name (the #4980 ruling on G-32).
		toast.info(hasLogin ? p.doneChange : p.doneSet(res.data.username ?? login ?? name), { icon: Check });
	}
</script>

<ResponsiveSheet
	open={true}
	title={hasLogin ? t.you.account.changePw : p.titleSet}
	size="auto"
	data-screen="G-32"
	data-region="sheet"
	initialFocus={initialFocus}
	onclose={() => void onclose()}
>
	<form
		id="pw-form"
		class="form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		{#if hasLogin}
			<div data-region="username-row" bind:this={userRow}>
				<SettingsRow
					label={u.label}
					helper={u.change}
					control={{
						kind: 'navigate',
						href: '/you/account/password',
						value: party.me?.username ?? '',
						onnavigate: (e: MouseEvent) => {
							e.preventDefault();
							onusername();
						}
					}}
				/>
			</div>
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
			<Label for="pw1">{t.join.login.password}</Label>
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
	</form>
	{#snippet footer()}
		<SheetActions
			primary={{
				type: 'submit',
				form: 'pw-form',
				label: p.save,
				icon: Check,
				loading: saving,
				loadingLabel: t.state.saving,
				offline: !online
			}}
		/>
	{/snippet}
</ResponsiveSheet>

<style>
	.form {
		display: grid;
		gap: var(--enc-space-base);
	}
	/* showPlate's scroll lands on a whole pixel: a margin keeps the plate's last subpixel off the sheet's edge. */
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
	/* The prototype's `.field label`: body size and line, bold (not Label's own smaller size). */
	.field :global(label) {
		font-size: var(--enc-font-size-phone-body);
		line-height: var(--enc-font-line-height-body);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	/* §3 and the prototype's `.inp`: action-high fields at the title size (at least 16 px, so iOS doesn't zoom).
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
</style>
