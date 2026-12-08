<!-- A-08 R5-100: a job's on/off switch in its card's header (admin.css `.tglb`), named by its full phrase. Turning off
  the last online worker for the job asks first (R4B-02). It shows the new state at once; a refusal throws, so it
  flips back (C-SET-01). -->
<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';

	interface Props {
		label: string;
		checked: boolean;
		/** C-BTN-02: why it can't change now (offline), read with the switch. */
		disabledReason?: string;
		confirmOff?: Omit<ComponentProps<typeof Confirm>, 'open' | 'oncancel' | 'onconfirm'>;
		onchange: (on: boolean) => Promise<void>;
	}
	let { label, checked, disabledReason, confirmOff, onchange }: Props = $props();

	const id = $props.id();
	let held = $state<boolean | null>(null);
	let asking = $state(false);
	const on = $derived(held ?? checked);

	async function set(v: boolean) {
		held = v;
		await onchange(v).catch(() => {});
		held = null;
	}
</script>

<button
	type="button"
	class="tglb"
	role="switch"
	aria-checked={on}
	aria-label={label}
	aria-busy={held !== null || undefined}
	aria-describedby={disabledReason ? `${id}-why` : undefined}
	disabled={Boolean(disabledReason)}
	onclick={() => (on && confirmOff ? (asking = true) : void set(!on))}
>
	<span class="tgl"><i><Check aria-hidden="true" /></i></span>
</button>
{#if disabledReason}<span class="vh" id="{id}-why">{disabledReason}</span>{/if}
{#if confirmOff}
	<Confirm
		{...confirmOff}
		open={asking}
		oncancel={() => (asking = false)}
		onconfirm={async () => {
			asking = false;
			void set(false);
		}}
	/>
{/if}

<style>
	.tglb {
		display: flex;
		flex: none;
		align-items: center;
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		cursor: pointer;
	}
	/* C13's switch (SettingsRow `.tgl`): on, the thumb moves, the track fills cyan and a tick shows. */
	.tgl {
		position: relative;
		width: var(--enc-size-art-row);
		height: calc(var(--enc-size-avatar) + var(--enc-space-3xs));
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-bezel);
		transition:
			background-color var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			box-shadow var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.tgl i {
		position: absolute;
		top: 50%;
		left: var(--enc-space-3xs);
		display: grid;
		place-items: center;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		background: var(--enc-color-text-secondary);
		color: var(--enc-color-accent-add);
		transform: translateY(-50%);
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.tgl i :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		opacity: 0;
	}
	[aria-checked='true'] .tgl {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-accent-add);
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
	}
	[aria-checked='true'] .tgl i {
		background: var(--enc-color-text-on-neon);
		transform: translate(
			calc(var(--enc-size-art-row) - var(--enc-size-icon) - var(--enc-space-3xs) * 2 - var(--enc-border-line) * 2),
			-50%
		);
	}
	[aria-checked='true'] .tgl i :global(svg) {
		opacity: 1;
	}
	.tglb:disabled {
		cursor: default;
	}
	.tglb:disabled .tgl {
		border-style: dashed;
		background: transparent;
	}
	.tglb:disabled .tgl i {
		background: var(--enc-color-text-dim);
	}
	.tglb:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
		outline-offset: var(--enc-space-3xs);
	}
</style>
