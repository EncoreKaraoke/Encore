<script lang="ts">
	// C5 search field (02 C5): the door on Discover is a link that looks like the field; the field reports what is
	// typed 150 ms after the last key, and its clear × empties it at once.
	import { resolve } from '$app/paths';
	import { Input } from '$lib/components/ui/input';
	import Close from '../icons/Close.svelte';
	import Search from '../icons/Search.svelte';

	interface SearchFieldProps {
		value: string;
		mode: 'door' | 'field';
		placeholder: string;
		/** The clear ×'s name. */
		clearLabel: string;
		label?: string;
		/** The field's name when it has no visible `label` (C-14's "Search songs to add"); else the placeholder. */
		ariaLabel?: string;
		/** `search` (G-06 §4) is a `searchbox`; `text` stays the default for the fields that filter in place. */
		type?: 'text' | 'search' | 'password';
		clearable?: boolean;
		/** Clear as its word, a link at the field's end (r6 `.field .link`), not the ×. */
		clearWord?: boolean;
		invalid?: boolean;
		describedBy?: string;
		maxlength?: number;
		oninput: (q: string) => void;
		onclear: () => void;
		ondoor?: () => void;
	}

	let {
		value = $bindable(''),
		mode,
		placeholder,
		clearLabel,
		label,
		ariaLabel,
		type = 'text',
		clearable = true,
		clearWord = false,
		invalid = false,
		describedBy,
		maxlength,
		oninput,
		onclear,
		ondoor
	}: SearchFieldProps = $props();

	const DEBOUNCE_MS = 150;
	const id = $props.id();
	let ref = $state<HTMLInputElement | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function typed() {
		clearTimeout(timer);
		timer = setTimeout(() => oninput(value), DEBOUNCE_MS);
	}
	function clear() {
		clearTimeout(timer);
		value = '';
		onclear();
		ref?.focus();
	}
	$effect(() => () => clearTimeout(timer));
</script>

{#if mode === 'door'}
	<a class="field door" href={resolve('/search')} onclick={ondoor}>
		<span class="icon" aria-hidden="true"><Search /></span>
		<span class="door-text">{placeholder}</span>
	</a>
{:else}
	{#if label}<label class="label" for={id}>{label}</label>{/if}
	<div class="field" class:clears={clearable && value} class:key={type === 'password'}>
		{#if type !== 'password'}<span class="icon" aria-hidden="true"><Search /></span>{/if}
		<Input
			variant="enc"
			bind:ref={ref}
			bind:value={value}
			id={id}
			type={type}
			placeholder={placeholder}
			aria-label={label ? undefined : (ariaLabel ?? placeholder)}
			aria-invalid={invalid || undefined}
			aria-describedby={describedBy}
			maxlength={maxlength}
			autocomplete="off"
			spellcheck={type === 'password' ? false : undefined}
			enterkeyhint={type === 'password' ? undefined : 'search'}
			oninput={typed}
		/>
		{#if clearable && value && clearWord}
			<button type="button" class="clear word" onclick={clear}>{clearLabel}</button>
		{:else if clearable && value}
			<button type="button" class="clear" aria-label={clearLabel} onclick={clear}><Close /></button>
		{/if}
	</div>
{/if}

<style>
	.label {
		display: block;
		margin-bottom: var(--enc-space-xs);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-semibold);
	}
	.field {
		position: relative;
		display: flex;
		align-items: center;
		width: 100%;
		color: var(--enc-color-text-secondary);
	}
	.icon {
		position: absolute;
		left: var(--enc-space-base);
		display: grid;
		pointer-events: none;
	}
	.icon :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* `input.encore-field` outranks Input's own variant rule, which sets the padding these replace. */
	/* #4778: "Song or artist" fits at 320. An empty field has no Clear, so its end padding is the small one
	   (`.clears` below gives Clear its room back). Past that it ends in "…" while the field hasn't focus; Chromium
	   clips a focused input's text, and G-06 focuses the field on arrival, hence the room. */
	/* A search input's native look paints its fill square past the pill's corners (seen on Search's hero). */
	.field :global(input.encore-field) {
		appearance: none;
		padding-left: calc(var(--enc-space-base) + var(--enc-size-icon-sm) + var(--enc-space-sm));
		padding-right: var(--enc-space-xs);
		text-overflow: ellipsis;
	}
	/* The clear × is ours; a search input's own cancel button would be a second one. */
	.field :global(input.encore-field::-webkit-search-cancel-button) {
		appearance: none;
	}
	.key :global(input.encore-field) {
		padding-left: var(--enc-space-base);
	}
	.clears :global(input.encore-field) {
		padding-right: calc(var(--enc-size-tap-min) + var(--enc-space-xs) * 2);
	}
	.clear {
		position: absolute;
		right: var(--enc-space-2xs);
		display: grid;
		place-items: center;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.clear.word {
		width: auto;
		padding-inline: var(--enc-space-sm);
		border-radius: var(--enc-radius-pill);
		background: none;
		color: var(--enc-color-text-secondary);
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		text-decoration: underline;
	}
	.clear :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.door {
		box-sizing: border-box;
		min-height: calc(var(--enc-size-tap) + var(--enc-space-2xs));
		padding: 0 var(--enc-space-base) 0 calc(var(--enc-space-base) + var(--enc-size-icon-sm) + var(--enc-space-sm));
		border-radius: var(--enc-radius-pill);
		/* A link that opens search, its "Search" label saying so: a card's edge, not an input's (app.css `.door`). */
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-base);
		font-size: var(--enc-font-size-phone-body);
		text-decoration: none;
	}
	.door-text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
