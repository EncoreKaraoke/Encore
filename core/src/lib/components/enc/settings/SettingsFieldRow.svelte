<!-- ENC-NGSET-002 in-row edit (settings.md §2, the row vocabulary's "In-row edit" and "Add"): a short text value
  edited where it shows, with one button (Save, Add or Make). At rest the value is a pill; `create` makes the row the
  dashed ＋ that ends a list it adds to. Enter or the button saves; Esc puts the row back unchanged. No page, no sheet. -->
<script lang="ts">
	import { tick } from 'svelte';
	import Plus from '../icons/Plus.svelte';

	interface Props {
		label: string;
		/** The value now; empty for a `create` row. */
		value?: string;
		/** The one button: "Save", "Add", "Make". */
		button: string;
		/** The field's hint while it is empty ("Power ballads"). */
		placeholder?: string;
		/** The ＋ row that ends a list ("Add a screen", "New crate"); editing, `label` names the field. */
		create?: string;
		maxlength?: number;
		/** Resolves to close the row; throws to keep it open with what was typed. */
		onsave: (value: string) => Promise<void>;
	}
	let { label, value = '', button, placeholder, create, maxlength, onsave }: Props = $props();

	const id = $props.id();
	let editing = $state(false);
	let draft = $state('');
	let busy = $state(false);
	let opener = $state<HTMLButtonElement | null>(null);
	let field = $state<HTMLInputElement | null>(null);

	async function start(): Promise<void> {
		draft = create ? '' : value;
		editing = true;
		await tick();
		field?.focus();
		field?.select();
	}
	async function stop(): Promise<void> {
		editing = false;
		await tick();
		opener?.focus();
	}
	async function save(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		const v = draft.trim();
		if (busy || !v) return;
		busy = true;
		try {
			await onsave(v);
			await stop();
		} catch {
			// Refused: `onsave` has said why, and the row stays open with what was typed (AR-22).
		} finally {
			busy = false;
		}
	}
</script>

{#if editing}
	<form class="row edit" onsubmit={save}>
		<label for="{id}-f" class="l">{label}</label>
		<input
			bind:this={field}
			bind:value={draft}
			id="{id}-f"
			class="f"
			placeholder={placeholder}
			maxlength={maxlength}
			autocomplete="off"
			onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), void stop())}
		/>
		<button type="submit" class="go" aria-busy={busy || undefined}>{button}</button>
	</form>
{:else if create}
	<button bind:this={opener} type="button" class="row add" onclick={start}
		><span class="plus" aria-hidden="true"><Plus /></span>{create}</button
	>
{:else}
	<div class="row">
		<span class="l" id="{id}-l">{label}</span>
		<button bind:this={opener} type="button" class="pill" aria-labelledby="{id}-l {id}-v" onclick={start}
			><span id="{id}-v">{value}</span></button
		>
	</div>
{/if}

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-primary);
	}
	.l {
		flex: 1;
		min-width: 0;
	}
	.edit .l {
		flex: none;
	}
	.pill,
	.f,
	.go,
	.add {
		appearance: none;
		font: inherit;
	}
	.pill,
	.f {
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-primary);
	}
	.pill {
		max-width: 60%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		cursor: pointer;
	}
	/* Editing, it widens and glows accent.add (the row vocabulary). */
	.f {
		flex: 1;
		min-width: 0;
		border: var(--enc-border-line) solid var(--enc-color-accent-add);
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
	}
	.go {
		flex: none;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-bold);
		cursor: pointer;
	}
	.add {
		width: 100%;
		border: 0;
		background: none;
		text-align: start;
		cursor: pointer;
	}
	.plus {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		border-radius: var(--enc-radius-sm);
		border: var(--enc-border-line) dashed var(--enc-color-border-strong);
		color: var(--enc-color-accent-add);
	}
	.plus :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
</style>
