<!-- G-04 Join: log in on this phone. A saved account's name and password make this phone that person's (D-34); the
  page then joins as returning (`onin`). Wrong name and wrong password read the same (R1); there is no lockout screen,
  only the server's 429 (R20). No length rule here: a password that is too short is simply wrong (§7).
  shortcut: a 500 is a plate in the sheet rather than S-02, until the sheet can hand a fault to the page. -->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { ApiOk, LoginPerson } from '$lib/contract';
	import { USERNAME_MAX } from '$lib/contract/me';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import { Spinner } from '$lib/components/ui/spinner';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { fixtureLoginPlate, loginOutcome } from './login';

	interface Props {
		open: boolean;
		/** The name to start from: the recognised phone's, or the one typed on G-01 before That's me. */
		prefill: string;
		onclose: () => void;
		/** Logged in as `name`: the page joins as returning. */
		onin: (name: string) => Promise<void>;
	}
	let { open, prefill, onclose, onin }: Props = $props();

	// shortcut: the name field takes the server's username length (24), not §4's 16, so no saved login is cut off;
	// pending EncoreUI's answer.
	let name = $state('');
	let password = $state('');
	let busy = $state(false);
	let plate = $state<'wrong' | 'locked' | 'error' | 'unsent' | null>(null);
	let pw = $state<HTMLInputElement | null>(null);

	const offline = $derived(party.connection === 'offline' || party.connection === 'reconnecting');
	const reason = $derived(offline ? t.state.conn.wait : !name.trim() || !password ? t.join.login.needBoth : undefined);

	// Each opening starts fresh from the prefill. D-32 `?state=login-error` / `login-locked`: the plate as a refused
	// login leaves it.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			name = prefill;
			password = '';
			busy = false;
			plate = fixtureLoginPlate(page.url);
		});
	});

	async function submit(): Promise<void> {
		if (busy || reason) return;
		busy = true;
		plate = null;
		let res: Response;
		try {
			res = await fetch('/api/account/login', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ username: name.trim(), password })
			});
		} catch {
			// No answer at all (a one-off drop the connection state may not show): say so, and Log in tries again.
			busy = false;
			plate = 'unsent';
			return;
		}
		const outcome = loginOutcome(res.status);
		if (outcome === 'in') {
			const body = (await res.json().catch(() => null)) as ApiOk<{ person: LoginPerson }> | null;
			return onin(body?.data?.person?.name ?? name.trim());
		}
		busy = false;
		plate = outcome;
		// §5: a wrong login clears the password and puts the cursor back in it.
		if (outcome === 'wrong') password = '';
		await tick();
		pw?.focus();
	}
</script>

<ResponsiveSheet open={open} title={t.join.login.title} size="auto" data-screen="G-04" data-ui="enc" onclose={onclose}>
	<form
		id="login-form"
		class="form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void submit();
		}}
	>
		<p class="intro">{t.join.login.body}</p>
		<div class="field">
			<label for="login-name">{t.join.login.name}</label>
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
		<div class="field">
			<label for="login-pw">{t.join.login.password}</label>
			<input
				id="login-pw"
				type="password"
				bind:this={pw}
				bind:value={password}
				autocomplete="current-password"
				enterkeyhint="go"
				aria-invalid={plate === 'wrong' || undefined}
				aria-describedby={plate ? 'login-err' : undefined}
				readonly={busy}
			/>
		</div>
		{#if plate}
			<Alert variant="error" role="alert" id="login-err" data-plate="error"
				><AlertIcon aria-hidden="true" />
				{#if plate === 'wrong'}
					<AlertTitle>{t.join.login.errorTitle}</AlertTitle>
					<AlertDescription>{t.join.login.errorBody}</AlertDescription>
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
		{#if busy}<p class="busy" aria-live="polite">
				<Spinner aria-hidden="true" role="presentation" />{t.join.login.busy}
			</p>{/if}
	</form>
	{#snippet footer()}
		<Button
			type="submit"
			form="login-form"
			variant="primary"
			size="action"
			block
			loading={busy}
			loadingLabel={t.join.login.cta}
			disabled={!!reason || busy}
			disabledReason={reason}><Check aria-hidden="true" />{t.join.login.cta}</Button
		>
	{/snippet}
</ResponsiveSheet>

<style>
	.form {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.intro {
		margin: 0;
	}
	.field {
		display: grid;
		gap: var(--enc-space-sm);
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
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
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
	.busy {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
</style>
