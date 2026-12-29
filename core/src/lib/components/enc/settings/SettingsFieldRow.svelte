<!-- ENC-NGSET-002 in-row edit (settings.md §2, the row vocabulary's "In-row edit" and "Add"): a short text value
  edited where it shows, with one button (Save, Add or Make). At rest the value is a pill; `create` makes the row the
  dashed ＋ that ends a list it adds to. Enter or the button saves; Esc puts the row back unchanged. No page, no sheet. -->
<script lang="ts">
	import { tick } from 'svelte';
	import Plus from '../icons/Plus.svelte';
	import Alert from '../icons/Alert.svelte';
	import { kitWordsIfAny } from '../kit-words';
	import { tapOfflineSoon } from '../disclosure/tap-offline';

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
		/** A password asked under the field and sent with it ("Current password", Account's Username). */
		proof?: string;
		/** Resolves to close the row, or to the line that keeps it open and says why (`proof`: that password was wrong,
		 *  so it is cleared and focused); throws to keep it open with Couldn't save. */
		onsave: (value: string, proof: string) => Promise<void | { line: string; proof?: boolean }>;
		/** S-01 §6 (#6335): offline the row (and Save, if open) is aria-disabled with the connection's reason, and a tap
		 *  toasts it. */
		offline?: boolean;
	}
	let { label, value = '', button, placeholder, create, maxlength, proof, onsave, offline = false }: Props = $props();

	const id = $props.id();
	// Outside a shell (a unit render) there are no words, and a refusal shows no line.
	const words = kitWordsIfAny();
	let editing = $state(false);
	let draft = $state('');
	let busy = $state(false);
	let refused = $state(false);
	let why = $state('');
	let secret = $state('');
	let opener = $state<HTMLButtonElement | null>(null);
	let field = $state<HTMLInputElement | null>(null);
	let proofField = $state<HTMLInputElement | null>(null);

	const off = $derived(offline ? { 'aria-disabled': true, 'aria-describedby': `${id}-o` } : {});
	async function start(): Promise<void> {
		if (offline) return tapOfflineSoon();
		draft = create ? '' : value;
		secret = '';
		why = '';
		editing = true;
		await tick();
		field?.focus();
		field?.select();
	}
	async function stop(): Promise<void> {
		editing = false;
		refused = false;
		secret = '';
		await tick();
		opener?.focus();
	}
	async function save(e: SubmitEvent): Promise<void> {
		e.preventDefault();
		if (offline) return tapOfflineSoon();
		const v = draft.trim();
		if (busy || !v) return;
		busy = true;
		refused = false;
		why = '';
		try {
			const no = await onsave(v, secret);
			if (!no) return void (await stop());
			why = no.line;
			if (no.proof) secret = '';
			await tick();
			(no.proof ? proofField : field)?.focus();
		} catch {
			// Refused: the row stays open with what was typed and says so (AR-22); `onsave` may also say why.
			refused = true;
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
		<button type="submit" class="go" aria-busy={busy || undefined} {...off}>{button}</button>
		{#if proof}
			<label for="{id}-p" class="l proof">{proof}</label>
			<input
				bind:this={proofField}
				bind:value={secret}
				id="{id}-p"
				class="f"
				type="password"
				autocomplete="current-password"
				onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), void stop())}
			/>
		{/if}
		{#if why || (refused && words)}
			<small class="err" role="alert"><Alert aria-hidden="true" />{why || words?.settingsRow.couldntSaveShort}</small>
		{/if}
	</form>
{:else if create}
	<button bind:this={opener} type="button" class="row add" onclick={start} {...off}
		><span class="plus" aria-hidden="true"><Plus /></span>{create}</button
	>
{:else}
	<div class="row">
		<span class="l" id="{id}-l">{label}</span>
		<button bind:this={opener} type="button" class="pill" aria-labelledby="{id}-l {id}-v" onclick={start} {...off}
			><span id="{id}-v">{value}</span></button
		>
	</div>
{/if}
{#if offline && words}<span id="{id}-o" hidden>{words.tapOffline}</span>{/if}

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
	.edit {
		flex-wrap: wrap;
	}
	/* The proof takes its own line under the value and Save. */
	.proof {
		flex-basis: 100%;
	}
	/* A refusal, under the field: the row's own line, as SettingsRow says Couldn't save. */
	.err {
		display: flex;
		flex-basis: 100%;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-status-error-text);
	}
	.err :global(svg) {
		flex: none;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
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
	button[aria-disabled='true'] {
		cursor: not-allowed;
		color: var(--enc-color-text-secondary);
	}
</style>
