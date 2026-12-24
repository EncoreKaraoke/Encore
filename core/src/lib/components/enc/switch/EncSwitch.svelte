<!-- ENC-NGF-006 EncSwitch (shell.md §2, `.tog`): a switch on its own, a tick in the knob when on. A tap or Space flips
  it and the change applies at once; there is no Save. Drawn by C13's SettingsSwitch. -->
<script lang="ts">
	import SettingsSwitch from '../settings/SettingsSwitch.svelte';

	interface Props {
		checked: boolean;
		label: string;
		disabled?: boolean;
		onchange?: (on: boolean) => void;
	}
	let { checked = $bindable(), label, disabled = false, onchange }: Props = $props();
</script>

<button
	type="button"
	class="enc-switch"
	role="switch"
	aria-checked={checked}
	aria-label={label}
	disabled={disabled}
	onclick={() => {
		checked = !checked;
		onchange?.(checked);
	}}
>
	<SettingsSwitch on={checked} off={disabled} />
</button>

<style>
	.enc-switch {
		appearance: none;
		display: inline-grid;
		place-items: center;
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: transparent;
		cursor: pointer;
	}
	.enc-switch:disabled {
		cursor: not-allowed;
	}
</style>
