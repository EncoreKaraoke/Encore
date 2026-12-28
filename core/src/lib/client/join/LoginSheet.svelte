<!-- G-04 Join: log in on this phone. A saved account's name and password make this phone that person's (D-34); the
  page then joins as returning (`onin`). Wrong name and wrong password read the same (R1); there is no lockout screen,
  only the server's 429 (R20). No length rule here: a password that is too short is simply wrong (§7).
  Use a reset code (G-04 §3, §5–§8, EncoreUI-Assets#6) swaps the password for the box's admin's
  one-time code and a new password (`POST /api/account/reset`), which keeps this phone as a login does.
  On the canvas (ENC-NGW-011, `inline`) it is a solo page in the join's column, with Cancel in place of the sheet's ×.
  shortcut: a 500 is a plate in the sheet rather than S-02, until the sheet can hand a fault to the page. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { offlineNow } from '$lib/party/connection-banner.svelte';
	import { PASSWORD_MIN, USERNAME_MAX, type LoginPerson } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { fixtureLoginPlate, loginOutcome } from './login';
	import { hereAll } from '$lib/client/wide/here';

	interface Props {
		open: boolean;
		/** The name to start from: the recognised phone's, or the one typed on G-01 before That's me. */
		prefill: string;
		onclose: () => void;
		/** Logged in as `name`: the page joins as returning. */
		onin: (name: string) => Promise<void>;
		/** ENC-NGW-011: on the canvas G-04 is a solo page in the join's column, not a sheet over it; the same entry. */
		inline?: boolean;
	}
	let { open, prefill, onclose, onin, inline = false }: Props = $props();
	const fixtures = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;

	// shortcut: the name field takes the server's username length (24), not §4's 16, so no saved login is cut off;
	// pending EncoreUI's answer.
	let name = $state('');
	let password = $state('');
	let busy = $state(false);
	let plate = $state<'wrong' | 'wrongCode' | 'rule' | 'locked' | 'error' | 'unsent' | null>(null);
	/** The server's own sentence for a new password it refuses (400), e.g. too short. */
	let rule = $state('');
	let pw = $state<HTMLInputElement | null>(null);
	let head = $state<HTMLElement | null>(null);
	// The reset step: the admin's code and a new password in place of the password.
	let resetting = $state(false);
	let code = $state('');

	const l = $derived(hereAll(t.join.login));
	const offline = $derived(offlineNow(party.connection));
	const missing = $derived(resetting ? !name.trim() || !code.trim() || !password : !name.trim() || !password);
	const reason = $derived(missing ? (resetting ? l.needAll : l.needBoth) : undefined);
	const cta = $derived(resetting ? l.resetCta : l.cta);

	function useReset(on: boolean): void {
		resetting = on;
		password = '';
		code = '';
		plate = null;
	}

	// Each opening starts fresh from the prefill. D-32 `?state=login-error` / `login-locked`: the plate as a refused
	// login leaves it.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			name = prefill;
			password = '';
			code = '';
			resetting = false;
			// `busy` is the request's own: a sheet reopened while one is out stays busy, so no second one goes (#4916).
			plate = fixtures ? fixtureLoginPlate(page.url) : null;
		});
		// The page has no dialog to move focus in, so it starts on its title, as the sheet does (AT-03).
		if (inline) void tick().then(() => head?.focus());
	});

	async function submit(): Promise<void> {
		if (busy || reason || offline) return;
		busy = true;
		plate = null;
		// Log in and the reset answer alike (#3999).
		const res = await api.post<{ person?: LoginPerson }>(
			resetting ? '/api/account/reset' : '/api/account/login',
			resetting ? { username: name.trim(), code: code.trim(), password } : { username: name.trim(), password }
		);
		// Busy until the join that follows has answered; then free again, so a sheet reopened after a refused join (a
		// 429, a full room) can send and close (#4956 review).
		if (res.ok) {
			try {
				await onin(res.data?.person?.name ?? name.trim());
			} finally {
				busy = false;
			}
			return;
		}
		const outcome = loginOutcome(res, resetting);
		busy = false;
		plate = outcome === 'in' ? null : outcome;
		// No answer at all (a one-off drop the connection state may not show): say so, and Log in tries again.
		if (outcome === 'unsent') return;
		// The catalogue's words for the server's refusal, never the server's own sentence (AR-35).
		if (outcome === 'rule') rule = [...password].length < PASSWORD_MIN ? l.pwShort(PASSWORD_MIN) : l.pwWeak;
		// §5: a wrong login clears the password and puts the cursor back in it.
		if (outcome === 'wrong' && !resetting) password = '';
		await tick();
		pw?.focus();
	}
</script>

{#snippet body()}
	<form
		id="login-form"
		class="form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void submit();
		}}
	>
		<div class="field">
			<label for="login-name">{t.playlist.name.label}</label>
			<input
				id="login-name"
				bind:value={name}
				maxlength={USERNAME_MAX}
				autocomplete="username"
				autocapitalize="none"
				enterkeyhint="next"
				readonly={busy}
			/>
		</div>
		{#if resetting}
			<div class="field">
				<label for="login-code">{l.code}</label>
				<input
					id="login-code"
					bind:value={code}
					autocomplete="one-time-code"
					autocapitalize="characters"
					enterkeyhint="next"
					aria-invalid={plate === 'wrongCode' || undefined}
					aria-describedby={plate ? 'login-err' : undefined}
					readonly={busy}
				/>
			</div>
		{/if}
		<div class="field">
			<label for="login-pw">{resetting ? l.newPassword : l.password}</label>
			<input
				id="login-pw"
				type="password"
				bind:this={pw}
				bind:value={password}
				autocomplete={resetting ? 'new-password' : 'current-password'}
				enterkeyhint="go"
				aria-invalid={plate === 'wrong' || plate === 'rule' || undefined}
				aria-describedby={plate ? 'login-err' : undefined}
				readonly={busy}
			/>
		</div>
		<!-- §3, §5: the plate sits right under the password, above Use a reset code. -->
		{#if plate}
			<Alert variant="error" role="alert" id="login-err" data-plate="error"
				><AlertIcon aria-hidden="true" />
				{#if plate === 'wrong'}
					<AlertTitle>{t.errors.bad_login}</AlertTitle>
					<AlertDescription>{l.errorBody}</AlertDescription>
				{:else if plate === 'wrongCode'}
					<AlertTitle>{l.wrongCode}</AlertTitle>
					<AlertDescription>{l.wrongCodeBody}</AlertDescription>
				{:else if plate === 'rule'}
					<AlertTitle>{rule}</AlertTitle>
				{:else}
					<AlertTitle
						>{plate === 'locked'
							? t.errors.rate_limited
							: plate === 'unsent'
								? t.state.couldntSave
								: t.state.error.bodyNoPlace}</AlertTitle
					>
				{/if}
			</Alert>
		{/if}
		{#if inline}
			<!-- The solo page's stack (r6 spot-join-login): Log in, Use a reset code, Cancel, each the column's width. -->
			<div class="acts" data-region="moment-actions">
				<Button
					type="submit"
					variant="primary"
					size="action"
					block
					loading={busy}
					loadingLabel={cta}
					disabled={!!reason || busy}
					disabledReason={reason}
					reasonToast
					offline={offline}>{cta}</Button
				>
				<!-- While Logging in… (its own loading state says so) these two do nothing, as the sheet's × does (S-06,
				  #4916), rather than disable with no reason to give (C-BTN-02, as G-03's). -->
				<Button variant="secondary" size="action" block onclick={() => busy || useReset(!resetting)}
					>{resetting ? l.backToLogin : l.reset}</Button
				>
				<Button variant="secondary" size="action" block onclick={() => busy || onclose()}>{t.state.cancel}</Button>
			</div>
		{:else}
			<button type="button" class="lnk" onclick={() => useReset(!resetting)} disabled={busy}
				>{resetting ? l.backToLogin : l.reset}</button
			>
		{/if}
		{#if busy}<p class="busy" aria-live="polite">
				<Spinner aria-hidden="true" role="presentation" />{l.busy}
			</p>{/if}
	</form>
{/snippet}

{#if inline}
	<main data-region="moment" data-screen="G-04" class="solo">
		<div class="col">
			<!-- r6 draws no title; the page keeps one for a screen reader, which starts there. -->
			<h1 class="vh" tabindex="-1" bind:this={head}>{resetting ? l.reset : l.title}</h1>
			{@render body()}
		</div>
	</main>
{:else}
	<!-- S-06: ×, Escape and the scrim do nothing while "Logging in…" (#4916). -->
	<ResponsiveSheet
		open={open}
		title={resetting ? l.reset : l.title}
		size="auto"
		data-screen="G-04"
		busy={busy}
		onclose={onclose}
	>
		{@render body()}
		{#snippet footer()}
			<SheetActions
				primary={{
					type: 'submit',
					form: 'login-form',
					label: cta,
					icon: Check,
					loading: busy,
					loadingLabel: cta,
					disabled: !!reason || busy,
					disabledReason: reason,
					reasonToast: true,
					offline
				}}
			/>
		{/snippet}
	</ResponsiveSheet>
{/if}

<style>
	/* ENC-NGW-011: the solo page, as G-01's on the canvas: one 32rem column, centred both ways. */
	.solo {
		box-sizing: border-box;
		min-height: 100dvh;
		display: flex;
		width: 100%;
	}
	.col {
		box-sizing: border-box;
		width: 100%;
		max-width: calc(32rem + var(--enc-space-base) * 2);
		margin: auto;
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	.acts {
		display: grid;
		gap: var(--enc-space-sm);
	}
	/* The prototype's sheet body and field gaps (`.sbody`, `.field`), as the Password and Username sheets. */
	.form {
		display: grid;
		gap: var(--enc-space-base);
	}
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	label {
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	/* The same field as G-01's name (§3.3): 56 high, text at least 16 px, the focus edge and halo. */
	input {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--enc-size-action);
		padding-inline: var(--enc-space-base);
		border: var(--enc-border-line) solid var(--enc-color-border-control);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-title);
	}
	input:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus-halo);
		border-color: var(--enc-color-accent-focus);
	}
	/* A quiet text link, as G-01's Change colour: a tap target without a button's weight. */
	.lnk {
		justify-self: start;
		appearance: none;
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--enc-color-accent-add);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	.busy {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
</style>
