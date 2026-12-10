<!-- 00-shell §6 AdminLinkRow (A-20): the Admin link, masked, with Show and Copy. The full link is asked of
  /api/admin/link (admin only, no-store) only for Show or Copy, held in this component alone while shown, and
  dropped on Hide, after 30 s, when the tab is hidden and on leaving the page: never a store, storage or the URL.
  Copy copies the full link while it stays masked; with no clipboard it shows the link selected (ADM-SH-22). -->
<script lang="ts">
	import { tick } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { t } from '$lib/copy/en-admin';
	import { durations } from '$lib/design/tokens';
	import { Button } from '$lib/components/ui/button';
	import Key from '$lib/components/enc/icons/Key.svelte';
	import { copyOrSelect } from './CommandBlock.svelte';

	interface Props {
		masked: string;
		/** ENCORE_ADMIN_TOKEN is set: no link to show. */
		fixed: boolean;
		/** The full link, or null when it couldn't be had (refused calls already went to A-04). */
		fetchLink: () => Promise<string | null>;
		disabledReason?: string;
	}
	let { masked, fixed, fetchLink, disabledReason }: Props = $props();

	const k = t.admin.access.key;
	const SHOW_MS = 30_000;
	let link = $state<string | null>(null);
	let failed = $state(false);
	let done = $state<'copied' | 'selected' | null>(null);
	let code = $state<HTMLElement | null>(null);
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let doneTimer: ReturnType<typeof setTimeout> | undefined;

	function hide(): void {
		clearTimeout(hideTimer);
		link = null;
	}
	function reveal(full: string): void {
		// A fetch that lands after the tab was hidden must not show the link nobody is looking at.
		if (document.visibilityState === 'hidden') return;
		link = full;
		clearTimeout(hideTimer);
		hideTimer = setTimeout(hide, SHOW_MS);
	}
	async function get(): Promise<string | null> {
		failed = false;
		const full = await fetchLink();
		failed = full === null;
		return full;
	}
	async function toggle(): Promise<void> {
		if (link) return hide();
		const full = await get();
		if (full) reveal(full);
	}
	async function copy(): Promise<void> {
		const full = link ?? (await get());
		if (!full) return;
		// Masked, the code element shows the masked text, so a selection has to show the link first.
		if (!link && !(window.isSecureContext && navigator.clipboard)) {
			reveal(full);
			await tick();
		}
		done = await copyOrSelect(full, code);
		if (done === 'selected' && !link) reveal(full);
		clearTimeout(doneTimer);
		doneTimer = setTimeout(() => (done = null), durations.done);
	}

	beforeNavigate(hide);
	$effect(() => {
		const onVisibility = () => document.visibilityState === 'hidden' && hide();
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			document.removeEventListener('visibilitychange', onVisibility);
			clearTimeout(hideTimer);
			clearTimeout(doneTimer);
			link = null;
		};
	});
	// A selection still reads "Copied" (ADM-SH-22): the text is ready to copy by hand.
	const copyLabel = $derived(done ? k.copied : k.copy);
</script>

<div class="link" data-region="admin-link">
	<span class="head">
		<Key class="si" aria-hidden="true" />
		<span class="txt">
			<span class="lbl">{k.link}</span>
			{#if fixed}<small>{k.fixed}</small>{/if}
		</span>
	</span>
	{#if !fixed}
		<!-- The prototype's `.pre`: the link and its buttons in one sunken box; the buttons wrap under a long link. -->
		<span class="pre">
			<code bind:this={code} data-shown={link ? '' : undefined}>{link ?? masked}</code>
			<span class="btns">
				<Button
					variant="quiet"
					size="tap"
					aria-pressed={link ? 'true' : 'false'}
					disabled={!!disabledReason}
					disabledReason={disabledReason}
					reasonToast
					onclick={toggle}>{link ? k.hide : k.show}</Button
				>
				<!-- The reason is a tap toast, not a line: A-20 says it once, under Make a new admin key (#3812). -->
				<Button
					variant="quiet"
					size="tap"
					disabled={!!disabledReason}
					disabledReason={disabledReason}
					reasonToast
					onclick={copy}><span aria-live="polite">{copyLabel}</span></Button
				>
			</span>
		</span>
		{#if failed}
			<small class="err" role="alert"
				>{t.admin.access.linkFailed}
				<button type="button" class="lnk" onclick={toggle}>{t.admin.accounts.retry}</button></small
			>
		{/if}
	{/if}
</div>

<style>
	.link {
		display: grid;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	/* C13's row head: the icon before the name, as SettingsRow draws it. */
	.head {
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.head > :global(.si) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-text-secondary);
	}
	.txt {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--enc-space-3xs);
		min-width: 0;
		overflow-wrap: break-word;
	}
	/* ENCORE_ADMIN_TOKEN can't fit at 320 and 130 %: like a long name, it may break (QA word-split allows `anywhere`). */
	.txt > small {
		overflow-wrap: anywhere;
	}
	.lbl {
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-semibold);
	}
	.pre {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-xs) var(--enc-space-xs) var(--enc-space-xs) var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-sunken);
	}
	.pre > code {
		flex: 1 1 calc(var(--enc-size-tile) * 1.2);
		min-width: 0;
		color: var(--enc-color-text-primary);
	}
	small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.err {
		color: var(--enc-color-status-warn-fg);
	}
	.lnk {
		min-block-size: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
	/* The link wraps anywhere, so a long address never pushes the buttons off a 320 px phone (A-20 §3). */
	code {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
		word-break: break-all;
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	/* A-20 §3: in the phone shell (a portrait tablet too) Show and Copy sit on their own row under the link. */
	@media (width < 60em) {
		.pre > code {
			flex-basis: 100%;
		}
	}
</style>
