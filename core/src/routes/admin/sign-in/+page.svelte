<!-- A-04, the admin door. shortcut: the minimum page the gate and the sign-in sequence need (ENC-ADMA-001, 00-shell
  §3.2): the link's "Signing you in…", the expired banner and a plain key form. A-04's own PR (#2076) replaces it. -->
<script lang="ts">
	import { getContext, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { useEncUi } from '$lib/design/ui';
	import { t } from '$lib/copy/en-admin';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import { LINK_KEY, type TakeLinkKey } from '$lib/admin/link-key';
	import { safeAdminNext } from '$lib/admin/next';
	import { signInWithKey } from '$lib/admin/sign-in';

	useEncUi();
	const takeLinkKey = getContext<TakeLinkKey | undefined>(LINK_KEY);

	const s = t.admin.signIn;
	const next = $derived(safeAdminNext(page.url.searchParams.get('next')));
	const expired = $derived(page.url.searchParams.has('expired'));
	let key = $state('');
	let busy = $state(false);
	let fromLink = $state(false);
	let error = $state<string | null>(null);

	async function signIn(presented: string): Promise<void> {
		busy = true;
		error = null;
		const result = await signInWithKey(presented);
		// The key leaves memory either way (ADM-SH-14).
		key = '';
		busy = false;
		fromLink = false;
		// AR-30: sign-in is a moment, so A-06 (or `next`) replaces it in history. `next` is a runtime path, safeAdminNext'd.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		if (result === 'ok') return goto(next, { replaceState: true, invalidateAll: true });
		error = result === 'wrong' ? s.wrongKey : s.unreachable;
	}

	onMount(() => {
		const linkKey = takeLinkKey?.();
		if (!linkKey) return;
		fromLink = true;
		void signIn(linkKey);
	});
</script>

<svelte:head><title>{s.docTitle}</title></svelte:head>

<main data-ui="enc" class="door">
	{#if fromLink}
		<section aria-busy="true">
			<h1>{s.linkTitle}</h1>
			<p>{s.linkLine}</p>
		</section>
	{:else}
		<h1>{s.title}</h1>
		{#if expired}
			<Alert variant="warn" role="status">
				<Clock aria-hidden="true" />
				<AlertTitle>{s.expiredTitle}</AlertTitle>
				<AlertDescription>{s.expiredLine}</AlertDescription>
			</Alert>
		{/if}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				if (key.trim()) void signIn(key);
			}}
		>
			<label for="admin-key">{s.keyLabel}</label>
			<Input
				id="admin-key"
				type="password"
				autocomplete="off"
				spellcheck="false"
				readonly={busy}
				aria-invalid={error === s.wrongKey}
				aria-describedby={error ? 'kerr' : undefined}
				bind:value={key}
			/>
			{#if error}<p id="kerr" role="alert">{error}</p>{/if}
			<Button type="submit" variant="primary" block loading={busy} loadingLabel={s.submitting}>{s.submit}</Button>
		</form>
	{/if}
</main>

<style>
	/* A-04 §3: one centred column, the page padding space.2xl / space.base. */
	.door {
		box-sizing: border-box;
		width: min(100%, calc(var(--enc-size-phone) * 1.25));
		margin: 0 auto;
		padding: var(--enc-space-2xl) var(--enc-space-base);
		display: grid;
		gap: var(--enc-space-lg);
	}
	h1 {
		margin: 0;
		font-size: var(--enc-font-size-phone-heading);
	}
	p {
		margin: 0;
	}
	form {
		display: grid;
		gap: var(--enc-space-sm);
	}
</style>
