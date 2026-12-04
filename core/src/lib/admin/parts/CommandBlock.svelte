<!-- 00-shell §6 CommandBlock: a mono command that wraps anywhere, with its own Copy (ADM-SH-22). Copy writes with the
  clipboard API on a secure page, else selects the text for a copy by hand; either way it reads "Copied" for 2 s. -->
<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { durations } from '$lib/design/tokens';
	import { t } from '$lib/copy/en-admin';

	interface Props {
		id: string;
		text: string;
		copy?: boolean;
	}
	let { id, text, copy = true }: Props = $props();

	let code = $state<HTMLElement | null>(null);
	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(timer));

	async function onclick(): Promise<void> {
		if (window.isSecureContext && navigator.clipboard) await navigator.clipboard.writeText(text).catch(() => {});
		else if (code) getSelection()?.selectAllChildren(code);
		copied = true;
		clearTimeout(timer);
		timer = setTimeout(() => (copied = false), durations.done);
	}
</script>

<div class="cmd" data-command={id}>
	<code id={id} bind:this={code}>{text}</code>
	{#if copy}
		<Button variant="quiet" size="tap" aria-describedby={id} onclick={onclick}
			><span aria-live="polite">{copied ? t.admin.copy.done : t.admin.copy.label}</span></Button
		>
	{/if}
</div>

<style>
	/* The command takes the row and wraps anywhere; Copy stays at its end, so a long command doesn't push it down. */
	.cmd {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-sm);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-ink-1);
	}
	code {
		flex: 1 1 0;
		min-width: 0;
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
</style>
