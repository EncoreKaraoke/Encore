<!-- C1d PlaybackRow (02 C1d, H-05): Restart, Pause/Resume and Skip as three round 44 px buttons, labels underneath,
  quieter than the reactions. A locked one stays focusable and opens C-24; an offline or not-yet one is disabled, and
  the row says why. Client-only (AR-06). -->
<script lang="ts">
	import type { Component } from 'svelte';
	import type { Capability, LockView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Play from '$lib/components/enc/icons/Play.svelte';
	import Previous from '$lib/components/enc/icons/Previous.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';

	type Control = 'restart' | 'pause' | 'skip';
	interface Props {
		paused: boolean;
		canRestart: Capability;
		canPause: Capability;
		canSkip: Capability;
		/** Skip becomes End song; the caller asks "End your song early?" first. */
		mySong: boolean;
		/** C-BTN-02: required while any button is disabled; one line under the row, linked by aria-describedby. */
		disabledReason?: string;
		/** Who locked the row's controls (C-24), for the locked buttons' names. */
		lock?: LockView | null;
		onrestart: () => void;
		ontogglepause: () => void;
		onskip: () => void;
		/** Opens C-24. */
		onlocked: (control: Control) => void;
		/** ENC-NGNOW-001: Now's transport, larger circles whose words are their names alone, with no rule above. */
		bare?: boolean;
	}
	let {
		paused,
		canRestart,
		canPause,
		canSkip,
		mySong,
		disabledReason,
		lock = null,
		onrestart,
		ontogglepause,
		onskip,
		onlocked,
		bare = false
	}: Props = $props();

	const c = t.room.playback;
	const reasonId = $props.id();
	// Your own song is never locked to you: End song stays yours (R3-02).
	const skipCap = $derived(mySong && canSkip === 'locked' ? 'yes' : canSkip);
	type Btn = { control: Control; cap: Capability; icon: Component; label: string; on?: boolean };
	const buttons = $derived<(Btn & { act: () => void })[]>([
		// Now's transport draws Restart as ⏮ (the next-gen spot-now and now-mine).
		{ control: 'restart', cap: canRestart, icon: bare ? Previous : Restart, label: c.restart, act: onrestart },
		{
			control: 'pause',
			cap: canPause,
			icon: paused ? Play : Pause,
			label: paused ? c.resume : c.pause,
			on: paused,
			act: ontogglepause
		},
		{
			control: 'skip',
			cap: skipCap,
			icon: Skip,
			// Named by its visible label alone (SC 2.5.3); the confirm says "End your song early?".
			label: mySong ? c.endSong : t.host.control.skip.label,
			act: onskip
		}
	]);
	const anyOff = $derived(buttons.some((b) => b.cap === 'offline' || b.cap === 'none'));
	const offline = $derived(buttons.some((b) => b.cap === 'offline'));
	const host = $derived(lock?.by.firstName);
	const lockedName = (label: string) => (host ? c.lockedAria(label, host) : c.lockedAriaNoHost(label));
</script>

<div class="row" class:bare={bare}>
	<div
		class="pbrow"
		role="group"
		aria-label={c.label}
		aria-describedby={anyOff && disabledReason ? reasonId : undefined}
	>
		{#each buttons as b (b.control)}
			{@const locked = b.cap === 'locked'}
			{@const Icon = locked ? Lock : b.icon}
			<button
				type="button"
				class="pbb"
				class:on={b.on && !locked}
				class:lk={locked}
				disabled={b.cap === 'offline' || b.cap === 'none'}
				aria-label={locked ? lockedName(b.label) : undefined}
				onclick={() => (locked ? onlocked(b.control) : b.act())}
			>
				<span class="o"><Icon /></span><span class:vh={bare}>{b.label}</span>
			</button>
		{/each}
	</div>
	{#if anyOff && disabledReason}
		<p id={reasonId} class="note">
			{#if offline}<Wifi />{/if}{disabledReason}
		</p>
	{/if}
</div>

<style>
	/* A container, so the row's labels never widen the card (#5387 nit 8). */
	.row {
		display: grid;
		gap: var(--enc-space-xs);
		container-type: inline-size;
	}
	.pbrow {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--enc-space-sm) var(--enc-space-xl);
		padding-top: var(--enc-space-sm);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.pbb {
		appearance: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--enc-space-3xs);
		min-width: var(--enc-size-tap);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--enc-color-text-secondary);
		font: inherit;
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-semibold);
		cursor: pointer;
	}
	.o {
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		border-radius: 50%;
		display: grid;
		place-items: center;
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		color: var(--enc-color-text-primary);
	}
	.pbb :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.pbb:hover:not(:disabled) .o,
	.pbb:focus-visible .o {
		background: var(--enc-color-surface-raised);
	}
	/* Now's `.trans`: 52 px circles an `xl` apart, on the page with no rule above them. */
	.bare .pbrow {
		padding-top: 0;
		border-top: 0;
	}
	.bare .o {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
	}
	.pbb.on .o {
		border-color: var(--enc-color-accent-add);
		color: var(--enc-color-accent-add);
	}
	.pbb.lk .o {
		border-style: dashed;
		color: var(--enc-color-text-secondary);
	}
	.pbb:disabled {
		cursor: not-allowed;
		opacity: var(--enc-opacity-disabled);
	}
	.note {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-2xs);
		margin: 0;
		text-align: center;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.note :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		flex: none;
		color: var(--enc-color-status-warn-fg);
	}
</style>
