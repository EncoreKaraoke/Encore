<script lang="ts">
	// C5 code input (02 C5, C-CODE-01): six boxes in 4 + 2 on input-otp. Completing the code does not submit (G-02 §6).
	import * as InputOTP from '$lib/components/ui/input-otp';
	import { t } from '$lib/copy';
	import { CODE_LENGTH, CODE_PATTERN, normaliseCode } from './code';

	interface CodeInputProps {
		value: string;
		invalid: boolean;
		describedBy?: string;
		/** The dim hint over empty boxes; none when the screen's own text already says it (G-02). */
		placeholder?: string;
		oncomplete: (code: string) => void;
	}

	let { value = $bindable(''), invalid, describedBy, placeholder, oncomplete }: CodeInputProps = $props();

	// R5-04: the boxes show "ABCD 12"; a screen reader hears the format in words.
	const formatId = $props.id();

	// input-otp's own pattern check runs on `input`, too late to stop the character, so refuse it before it lands.
	// Pastes carry no `data` here and go through pasteTransformer instead.
	const pattern = new RegExp(CODE_PATTERN);
	function guard(e: InputEvent) {
		const el = e.currentTarget as HTMLInputElement;
		if (!e.data) return;
		const start = el.selectionStart ?? el.value.length;
		const next = (el.value.slice(0, start) + e.data + el.value.slice(el.selectionEnd ?? start)).slice(0, CODE_LENGTH);
		if (!pattern.test(next)) e.preventDefault();
	}
</script>

<div class="code" role="group" aria-label={t.join.code.label}>
	<InputOTP.Root
		bind:value={() => value, (v) => (value = v.toUpperCase())}
		maxlength={CODE_LENGTH}
		pattern={CODE_PATTERN}
		pasteTransformer={normaliseCode}
		onComplete={(code: string) => oncomplete(code.toUpperCase())}
		aria-label={t.join.code.label}
		aria-invalid={invalid || undefined}
		aria-describedby={describedBy ? `${describedBy} ${formatId}` : formatId}
		inputmode="text"
		autocapitalize="characters"
		autocomplete="off"
		onbeforeinput={guard}
	>
		{#snippet children({ cells })}
			<InputOTP.Group>
				{#each cells.slice(0, 4) as cell, i (i)}<InputOTP.Slot cell={cell} aria-invalid={invalid || undefined} />{/each}
			</InputOTP.Group>
			<span class="gap" aria-hidden="true"></span>
			<InputOTP.Group>
				{#each cells.slice(4) as cell, i (i)}<InputOTP.Slot cell={cell} aria-invalid={invalid || undefined} />{/each}
			</InputOTP.Group>
		{/snippet}
	</InputOTP.Root>
	{#if placeholder && !value}<span class="placeholder" aria-hidden="true">{placeholder}</span>{/if}
	<span id={formatId} hidden>{t.join.code.format}</span>
</div>

<style>
	/* The boxes narrow with a tight row (320 px) instead of spilling: the hidden input is the one tap target. */
	.code {
		position: relative;
		container-type: inline-size;
		width: 100%;
		max-width: calc(6 * var(--enc-size-tap) + 4 * var(--enc-space-xs) + var(--enc-space-md));
	}
	.gap {
		flex: none;
		width: var(--enc-space-md);
	}
	/* bits-ui writes the root's position and its input's font size once it runs; written here too, so the input that
	   covers the boxes sits over them from the server's HTML and the first frame moves nothing (ENC-JOIN-090). */
	.code :global([data-pin-input-root]) {
		position: relative;
		--bits-pin-input-root-height: var(--enc-size-tap);
	}
	.code :global([data-slot='input-otp-slot']) {
		width: min(var(--enc-size-tap), calc((100cqi - 4 * var(--enc-space-xs) - var(--enc-space-md)) / 6));
		text-transform: uppercase;
	}
	/* The real input covers all six boxes; input-otp zeroes its outline inline, so the global ring needs !important. */
	.code :global(input:focus-visible) {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus) !important;
		outline-offset: var(--enc-border-focus-offset);
		border-radius: var(--enc-radius-sm);
	}
	.placeholder {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		pointer-events: none;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
