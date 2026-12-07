<!-- 00-shell §6 CommandBlock: a mono command that wraps anywhere, with its own Copy (ADM-SH-22). Copy writes with the
  clipboard API on a secure page and reads "Copied"; with no clipboard (plain http, or a refused write) it selects the
  text for a copy by hand and reads "Selected". Either lasts 2 s. -->
<script lang="ts" module>
	/** Writes `text` to the clipboard when the page may, else selects `el`'s text. Which one happened. */
	export async function copyOrSelect(text: string, el: HTMLElement | null): Promise<'copied' | 'selected'> {
		if (window.isSecureContext && navigator.clipboard) {
			try {
				await navigator.clipboard.writeText(text);
				return 'copied';
			} catch {
				// Refused (no permission, no focus): fall through to a selection.
			}
		}
		if (el) getSelection()?.selectAllChildren(el);
		return 'selected';
	}
</script>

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
	let done = $state<'copied' | 'selected' | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(timer));

	async function onclick(): Promise<void> {
		done = await copyOrSelect(text, code);
		clearTimeout(timer);
		timer = setTimeout(() => (done = null), durations.done);
	}
	const label = $derived(
		done === 'copied' ? t.admin.copy.done : done === 'selected' ? t.admin.copy.selected : t.admin.copy.label
	);
</script>

<div class="cmd" data-command={id}>
	<code id={id} bind:this={code}>{text}</code>
	{#if copy}
		<Button variant="secondary" size="mini" aria-describedby={id} onclick={onclick}
			><span aria-live="polite">{label}</span></Button
		>
	{/if}
</div>

<style>
	/* The command takes the row and wraps anywhere; Copy stays at its end, so a long command doesn't push it down. The well is the prototype's `.pre` (admin.css):
	   sunken, a hairline, the command centred on Copy's row, and Copy is its `btn-ghost btn-sm`. */
	.cmd {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-xs) var(--enc-space-xs) var(--enc-space-xs) var(--enc-space-md);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-sunken);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	code {
		flex: 1 1 0;
		min-width: 0;
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
	/* On one line Copy is the row's tallest item, so this is still the prototype's centred row. When the command wraps,
	   Copy stays at its top, so A-05's first Copy is in view at 320 × 640 at 130 % (AT-04), not centred lines lower. */
	.cmd > :global(button) {
		align-self: flex-start;
	}
</style>
