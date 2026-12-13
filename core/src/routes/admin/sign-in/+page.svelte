<!-- A-04 Admin sign-in: the only door into Admin. The key form (with the expired banner), "Signing you in…" while the
  log link's key is tried, and the guest panel (`?guest`) for someone who wandered in. Under the admin top bar only
  (AdminShell `door`). Nothing about the box shows here but the admin's name on the guest panel. -->
<script lang="ts">
	import { getContext, onMount, tick } from 'svelte';
	import { goto, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy/en-admin';
	import { t as shared } from '$lib/copy';
	import { Alert, AlertTitle } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import { toast } from '$lib/components/enc/toast/toast';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Key from '$lib/components/enc/icons/Key.svelte';
	import { LINK_KEY, type TakeLinkKey } from '$lib/admin/link-key';
	import { safeAdminNext } from '$lib/admin/next';
	import { signInWithKey } from '$lib/admin/sign-in';

	let { data } = $props();

	const takeLinkKey = getContext<TakeLinkKey | undefined>(LINK_KEY);

	const s = t.admin.signIn;
	const next = $derived(safeAdminNext(page.url.searchParams.get('next')));
	const expired = $derived(page.url.searchParams.has('expired'));
	// §6.4: shown first whenever `?guest` is there, signed in or not; "I have the admin key" leaves it for the form.
	let guest = $state(page.url.searchParams.has('guest'));
	let key = $state('');
	let shown = $state(false);
	let busy = $state(false);
	let fromLink = $state(false);
	let error = $state<'wrong' | 'locked' | 'unreachable' | null>(null);
	let field = $state<HTMLInputElement | null>(null);
	let hydrated = $state(false);

	const message = $derived(
		error === 'wrong' ? s.wrongKey : error === 'locked' ? shared.errors.rate_limited : error ? s.unreachable : null
	);

	async function signIn(presented: string): Promise<void> {
		busy = true;
		error = null;
		const result = await signInWithKey(presented);
		busy = false;
		fromLink = false;
		if (typeof result === 'object') {
			// The key leaves memory once it has done its job (ADM-SH-14).
			key = '';
			const until = new Date(result.until).toLocaleDateString(undefined, { dateStyle: 'medium' });
			// A-04 §6.1, at every width: the top bar's lock says it only on a hover or tap.
			toast.info(s.toastSignedIn(until));
			// AR-30: sign-in is a moment, so A-06 (or `next`) replaces it in history. `next` is safeAdminNext'd.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			return void goto(next, { replaceState: true, invalidateAll: true });
		}
		error = result;
		// §5: focus goes back to the field with its text selected, so a paste replaces it.
		await tick();
		field?.focus();
		field?.select();
	}

	function submit(e: SubmitEvent): void {
		e.preventDefault();
		if (busy) return;
		// §6.1: empty asks nothing; it only puts the cursor in the field.
		if (!key.trim()) return void field?.focus();
		void signIn(key);
	}

	function haveKey(): void {
		guest = false;
		const url = new URL(page.url);
		url.searchParams.delete('guest');
		// This page's own URL with only `?guest` gone, so there is no route to resolve.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(url, page.state);
		void tick().then(() => field?.focus());
	}

	onMount(() => {
		hydrated = true;
		const linkKey = takeLinkKey?.();
		// Pasting the key is the whole task, so the key form's field takes focus on arrival, as the prototype draws it.
		if (!linkKey) {
			if (!guest) field?.focus({ preventScroll: true });
			return;
		}
		fromLink = true;
		void signIn(linkKey);
	});
</script>

<svelte:head><title>{s.docTitle}</title></svelte:head>

<div class="door">
	<section class="card" data-region="admin-sign-in" aria-labelledby="door-title" aria-busy={fromLink}>
		{#if guest}
			<!-- The guest panel has no field, so its h1 takes focus on arrival (#5202). -->
			<h1 id="door-title" tabindex="-1" {@attach (el) => el.focus({ preventScroll: true })}>{s.guest.title}</h1>
			<p>{s.guest.p1}</p>
			<p class="note">{s.guest.note(data.adminName ?? s.guest.someone)}</p>
			<div class="btns">
				<Button variant="primary" href={resolve('/')}><Back aria-hidden="true" />{s.guest.back}</Button>
				{#if data.admin.signedIn}
					<Button variant="quiet" href={resolve('/admin')}>{s.guest.openSignedIn}</Button>
				{:else}
					<Button variant="quiet" onclick={haveKey}>{s.guest.haveKey}</Button>
				{/if}
			</div>
		{:else if fromLink}
			<h1 id="door-title">{s.linkTitle}</h1>
			<p class="inrow"><Spinner aria-hidden="true" role="presentation" />{s.linkLine}</p>
		{:else}
			<header>
				<h1 id="door-title">{s.title}</h1>
			</header>
			{#if expired}
				<Alert variant="warn" role="status" class="banner">
					<Clock aria-hidden="true" />
					<AlertTitle>{s.expiredTitle}</AlertTitle>
				</Alert>
			{/if}
			<!-- `post`, and the key field has no `name`: a submit sends nothing, never a URL. Sign in stays off until the page
			  hydrates, so neither a tap nor Enter can post a form this page has no action for (a 403). -->
			<form method="post" novalidate onsubmit={submit}>
				<label for="admin-key">{s.keyLabel}</label>
				<div class="inrow">
					<Input
						id="admin-key"
						class="key"
						variant="enc"
						type={shown ? 'text' : 'password'}
						autocomplete="off"
						spellcheck="false"
						placeholder={s.keyPlaceholder}
						readonly={busy}
						aria-invalid={error === 'wrong' || undefined}
						aria-describedby={message ? 'kerr' : undefined}
						bind:ref={field}
						bind:value={key}
					/>
					<!-- DL-BLD-302: Show is `quiet` at `tap` size. -->
					<Button type="button" variant="quiet" size="tap" aria-pressed={shown} onclick={() => (shown = !shown)}
						>{shown ? s.hide : s.show}</Button
					>
				</div>
				{#if message}<p class="ferr" id="kerr" role="alert">
						<AlertIcon aria-hidden="true" /><span>{message}</span>
					</p>{/if}
				<Button
					type="submit"
					variant="primary"
					block
					disabled={!hydrated}
					disabledReason={s.loading}
					loading={busy}
					loadingLabel={s.submitting}><Key aria-hidden="true" />{s.submit}</Button
				>
			</form>
			<p><a class="help" href={resolve('/admin/key')}>{s.help}</a></p>
		{/if}
	</section>
</div>

<style>
	/* A-04 §3: the card is centred both ways in the page under the top bar (the prototype's `.door`, inside the page's
	   own inset). */
	.door {
		display: grid;
		place-items: center;
		min-height: calc(100dvh - var(--enc-size-row));
		padding: var(--enc-space-2xl) var(--enc-space-base);
	}
	/* A-04 §3: one card, ≈ 488 px at most. */
	.card {
		box-sizing: border-box;
		display: grid;
		gap: var(--enc-space-lg);
		width: min(100%, calc(var(--enc-size-phone) * 1.25));
		min-width: 0;
		padding: var(--enc-space-xl);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	/* The prototype's `.phead` and `.field`: each one tight group. */
	header,
	form {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	h1:focus {
		outline: none;
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
	}
	p {
		margin: 0;
	}
	/* The admin prototype's `.banner.warn`: a solid warn edge, padded `sm md` (the phone's warn plate is dashed). */
	.card :global([data-slot='alert'].banner) {
		border-style: solid;
		padding: var(--enc-space-sm) var(--enc-space-md);
	}
	/* Its title alone: the icon takes one row, not Alert's two (no empty row gap), set down to the title's line. */
	.card :global([data-slot='alert'].banner > svg) {
		grid-row: auto;
		margin-top: var(--enc-space-3xs);
	}
	.note {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	/* §3's 320 row and AT-08: at 320 the card fills the page's own width from its top, padded space.base, so Sign in is
	   in view without scrolling at 130 % text. Below 22.5em, so 360 keeps the centred card. A card from the top needs no
	   screen-high door, which would scroll the shell's own padding past an empty screen. */
	@media (width < 22.5em) {
		.door {
			place-items: start stretch;
			min-height: 0;
			padding: 0;
		}
		.card {
			padding: var(--enc-space-base);
		}
	}
	label {
		font-weight: var(--enc-font-weight-semibold);
	}
	/* The field and Show share a row; below 18em Show drops under the field. */
	.inrow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	/* C5's key field (A-04 §4), on the card's raised fill as the prototype's `.inp`; focus is its cyan edge and halo. */
	.inrow :global(input.key) {
		flex: 1 1 calc(18em - var(--enc-size-tap) - var(--enc-space-xs));
		min-width: 0;
		min-height: var(--enc-size-tap);
		background: var(--enc-color-surface-raised);
	}
	.inrow :global(input.key:focus-visible) {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus-halo);
		border-color: var(--enc-color-accent-focus);
	}
	.inrow :global(svg) {
		flex: none;
	}
	.ferr {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-2xs);
		color: var(--enc-color-status-error-text);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
	.ferr :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* §4: a 44 px tap height that takes no more room than its line, so the card keeps the prototype's rhythm. */
	.help {
		display: inline-flex;
		align-items: center;
		min-height: var(--enc-size-tap-min);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		color: var(--enc-color-accent-add);
		text-underline-offset: 0.2em;
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
</style>
