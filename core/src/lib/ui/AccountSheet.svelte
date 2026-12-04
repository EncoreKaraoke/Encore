<!-- Loaded on first open, and its CSS rides in that chunk, so no phone route pays for it up front (#1505). -->
<svelte:options css="injected" />

<script lang="ts">
	/* THE ACCOUNT SHEET (proposal 30 v2, PR 3): Log in on the join screen, and Log in on other phones on the You tab
	   (add a login, or change its password). A native modal <dialog>, as the reaction sheet: focus stays inside, Esc
	   or the backdrop closes it. The server's sentence is shown as it comes. See docs/FRONTEND.md#account-sheet. */
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { untrack } from 'svelte';
	import { legacyAccountError } from '$lib/ws/legacy-adapter';

	type Mode = 'login' | 'save' | 'change';
	let {
		mode,
		username: initial = '',
		onclose,
		ondone
	}: {
		mode: Mode;
		username?: string;
		onclose: () => void;
		ondone: (body: { username?: string }) => void;
	} = $props();

	let dialog = $state<HTMLDialogElement | undefined>();
	// A draft seeded once from the prop, so a parent re-render never rewrites what is being typed.
	let username = $state(untrack(() => initial));
	let password = $state('');
	let current = $state('');
	let shown = $state(false);
	let error = $state('');
	let busy = $state(false);
	// The server caps a password at 128 code points; `maxlength` counts UTF-16 units, so an emoji would cut it short.
	const PASSWORD_MAX = 128;
	function capped(e: Event): string {
		const field = e.currentTarget as HTMLInputElement;
		const v = Array.from(field.value).slice(0, PASSWORD_MAX).join('');
		if (v !== field.value) field.value = v;
		return v;
	}
	$effect(() => {
		dialog?.showModal();
		return () => dialog?.close();
	});

	// Log in with the host's one-time reset code instead, setting a new password (proposal 30 v2, PR 5).
	let withCode = $state(false);
	let code = $state('');
	const title = $derived(withCode ? 'Reset password' : mode === 'login' ? 'Log in' : 'Log in on other phones');
	const ready = $derived(
		!!username.trim() && !!password && (mode !== 'change' || !!current) && (!withCode || !!code.trim())
	);
	const endpoint = $derived(withCode ? '/api/account/reset' : mode === 'login' ? '/api/account/login' : '/api/account');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy || !ready) return;
		busy = true;
		error = '';
		const body = withCode
			? { username, code, password }
			: mode === 'change'
				? { username, password, currentPassword: current }
				: { username, password };
		try {
			const res = await fetch(endpoint, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			const answer = await res.json().catch(() => ({}));
			if (!res.ok) {
				error = legacyAccountError(res.status, answer); // shim: legacy-adapter
				// The server says one sentence for a wrong password and a lock alike, so the hint to wait comes from here,
				// from the first one: the owner may be on a phone that made none of the wrong tries. A 401 in save mode
				// means something else.
				if (res.status === 401 && !withCode && mode !== 'save')
					error += ' Five wrong tries lock this login for a minute.';
				return;
			}
			password = current = code = '';
			ondone(answer);
		} catch {
			error = 'Network error — try again.';
		} finally {
			busy = false;
		}
	}
</script>

<dialog
	class="sheet"
	aria-labelledby="account-sheet-h"
	bind:this={dialog}
	oncancel={(e) => (e.preventDefault(), onclose())}
	onclick={(e) => e.target === dialog && onclose()}
>
	<form onsubmit={submit}>
		<div class="grab" aria-hidden="true"></div>
		<h2 id="account-sheet-h">{title}</h2>
		<label class="field">
			<span>Username</span>
			<Input
				bind:value={username}
				autocomplete="username"
				autocapitalize="none"
				spellcheck={false}
				maxlength={24}
				enterkeyhint="next"
			/>
		</label>
		{#if mode === 'change'}
			<label class="field">
				<span>Current password</span>
				<Input
					type="password"
					value={current}
					oninput={(e: Event) => (current = capped(e))}
					autocomplete="current-password"
				/>
			</label>
		{/if}
		{#if withCode}
			<label class="field">
				<span>Reset code</span>
				<Input
					bind:value={code}
					autocomplete="one-time-code"
					autocapitalize="characters"
					spellcheck={false}
					maxlength={12}
				/>
			</label>
		{/if}
		<label class="field">
			<span>{mode === 'change' || withCode ? 'New password' : 'Password'}</span>
			<span class="pw">
				<Input
					type={shown ? 'text' : 'password'}
					value={password}
					oninput={(e: Event) => (password = capped(e))}
					autocomplete={mode === 'login' && !withCode ? 'current-password' : 'new-password'}
					enterkeyhint="go"
				/>
				<button
					type="button"
					class="eye"
					aria-label={shown ? 'Hide password' : 'Show password'}
					aria-pressed={shown}
					onclick={() => (shown = !shown)}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path
							d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
						/>
						<circle cx="12" cy="12" r="3" />
						{#if shown}<path d="m2 2 20 20" />{/if}
					</svg>
				</button>
			</span>
		</label>
		{#if error}<p class="err" role="alert">{error}</p>{/if}
		<Button type="submit" size="block" disabled={busy || !ready}>
			{#if busy}{mode === 'login' && !withCode ? 'Logging in…' : 'Saving…'}{:else}{mode === 'login' && !withCode
					? 'Log in'
					: 'Save'}{/if}
		</Button>
		{#if mode === 'login'}
			<Button
				variant="ghost"
				size="tap"
				onclick={() => {
					withCode = !withCode;
					error = '';
				}}>{withCode ? 'Log in with a password' : 'Use a reset code'}</Button
			>
		{/if}
	</form>
</dialog>

<style>
	/* A bottom sheet, the reaction sheet's own shape: the browser's modal dialog pinned to the bottom edge. */
	.sheet {
		position: fixed;
		inset: auto 0 0;
		width: 100%;
		max-width: var(--measure-prose);
		margin: 0 auto;
		box-sizing: border-box;
		padding: var(--space-md) var(--space-2xl) calc(var(--space-2xl) + env(safe-area-inset-bottom, 0px));
		border: 0;
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		background: var(--card);
		color: var(--ink);
	}
	.sheet::backdrop {
		background: var(--scrim-strong);
	}
	form {
		display: flex;
		flex-direction: column;
		gap: var(--space-md);
	}
	.grab {
		width: 36px;
		height: 4px;
		margin: 0 auto;
		border-radius: 2px;
		background: var(--line);
	}
	h2 {
		margin: 0;
		font-size: var(--ph-text-lg);
		font-weight: 600;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: var(--space-xs);
	}
	.field > span:first-child {
		font-size: var(--ph-text-sm);
		color: var(--ink-dim);
	}
	.pw {
		position: relative;
		display: block;
	}
	.pw :global(input) {
		padding-right: var(--tap);
	}
	.eye {
		position: absolute;
		inset: 0 0 0 auto;
		width: var(--tap);
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink-dim);
	}
	.eye svg {
		width: 1.25em;
		height: 1.25em;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.err {
		margin: 0;
		color: var(--danger-ink);
		font-size: var(--ph-text-md);
	}
	@media (prefers-reduced-motion: no-preference) {
		.sheet[open] {
			animation: sheet-up var(--motion-base) ease-out;
		}
	}
	@keyframes sheet-up {
		from {
			opacity: 0;
			transform: translateY(16px);
		}
	}
</style>
