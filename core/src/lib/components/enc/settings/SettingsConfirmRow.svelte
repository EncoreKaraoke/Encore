<script module lang="ts">
	/** AT-SET-07: one in-row confirm open at a time; opening one closes the one before. */
	let openId = $state<string | null>(null);
</script>

<!-- ENC-NGSET-002 in-row confirm (settings.md §2, the row vocabulary's "Destructive" and "In-row confirm"): a
  destructive row in error ink, text only, which turns into its question and two answers in place. The safe answer
  comes first, is named for staying, and takes focus; the risky one carries the danger ink and its verb. Esc or the safe
  answer puts the row back, with focus on it, and nothing changed. No sheet, no alert (NG-069). -->
<script lang="ts">
	import { tick } from 'svelte';
	import { slide } from 'svelte/transition';
	import { motion } from '$lib/design/motion';
	import SettingsSwitch from './SettingsSwitch.svelte';
	import { kitWords } from '../kit-words';
	import { tapOfflineSoon } from '../disclosure/tap-offline';

	interface Props {
		/** The row: "End the night", "Leave Maya's room". */
		label: string;
		/** "End the night for everyone?" */
		question: string;
		/** The safe answer: "Keep going", "Stay", "Cancel". */
		keep: string;
		/** The act's verb: "End", "Leave", "Remove". */
		act: string;
		onconfirm: () => Promise<void>;
		/** settings.md `.row.plain`: the row in body ink, for an act that loses nothing (Log out on this phone). */
		plain?: boolean;
		/** A switch row (Keep me on this phone): on, a tap asks before `onconfirm` turns it off; off, a tap turns it on. */
		toggle?: { on: boolean; onon: () => Promise<void> };
		/** S-01 §6 (#6267): offline the row and its act are aria-disabled with the connection's reason, and a tap
		 *  toasts it, so nobody is asked a question that can't be answered. Not a `fieldset` disable, which says nothing. */
		offline?: boolean;
	}
	let { label, question, keep, act, onconfirm, plain = false, toggle, offline = false }: Props = $props();

	const id = $props.id();
	const why = kitWords().tapOffline;
	const open = $derived(openId === id);
	let row = $state<HTMLButtonElement | null>(null);
	let safe = $state<HTMLButtonElement | null>(null);
	let busy = $state(false);

	$effect(() => {
		if (open) safe?.focus();
	});

	async function back(): Promise<void> {
		if (openId === id) openId = null;
		await tick();
		row?.focus();
	}
	async function confirm(): Promise<void> {
		if (offline) return tapOfflineSoon();
		if (busy) return;
		busy = true;
		try {
			await onconfirm();
			if (openId === id) openId = null;
		} finally {
			busy = false;
		}
	}
	async function tap(): Promise<void> {
		if (offline) return tapOfflineSoon();
		if (!toggle || toggle.on) return void (openId = id);
		if (busy) return;
		busy = true;
		try {
			await toggle.onon();
		} finally {
			busy = false;
		}
	}
	function onkeydown(e: KeyboardEvent): void {
		if (e.key !== 'Escape' || busy) return;
		e.preventDefault();
		void back();
	}
</script>

{#if open}
	<div
		class="ask"
		role="group"
		aria-labelledby="{id}-q"
		data-confirm-row="open"
		transition:slide={{ duration: motion.ms('tap') }}
	>
		<p id="{id}-q" class="q">{question}</p>
		<div class="pair">
			<button bind:this={safe} type="button" class="btn" aria-describedby="{id}-q" onclick={back} onkeydown={onkeydown}
				>{keep}</button
			>
			<button
				type="button"
				class="btn danger"
				aria-busy={busy || undefined}
				aria-disabled={offline || undefined}
				aria-describedby={offline ? `${id}-o` : undefined}
				onclick={confirm}
				onkeydown={onkeydown}>{act}</button
			>
		</div>
	</div>
{:else}
	<button
		bind:this={row}
		type="button"
		class="row"
		class:plain={plain || !!toggle}
		role={toggle ? 'switch' : undefined}
		aria-checked={toggle?.on}
		aria-busy={busy || undefined}
		aria-disabled={offline || undefined}
		aria-describedby={offline ? `${id}-o` : undefined}
		data-confirm-row
		onclick={tap}
		><span class="l">{label}</span>{#if toggle}<span class="end"><SettingsSwitch on={toggle.on} off={false} /></span
			>{/if}</button
	>
{/if}
{#if offline}<span id="{id}-o" hidden>{why}</span>{/if}

<style>
	.row,
	.btn {
		appearance: none;
		font: inherit;
		cursor: pointer;
	}
	.row {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		border: 0;
		background: none;
		color: var(--enc-color-status-error-text);
		font-size: var(--enc-font-size-phone-body);
		text-align: start;
	}
	.row.plain {
		color: var(--enc-color-text-primary);
	}
	.l {
		flex: 1;
		min-width: 0;
	}
	/* A flex box, so the switch (an inline span) takes its own size, as SettingsRow's end slot. */
	.end {
		display: flex;
		flex: none;
		padding-inline-start: var(--enc-space-sm);
	}
	.ask {
		display: grid;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-base);
		background: var(--enc-color-surface-raised);
	}
	.q {
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-primary);
	}
	.pair {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
	}
	.btn {
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-lg);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-bold);
	}
	.btn.danger {
		color: var(--enc-color-status-error-text);
	}
	/* Offline, as SettingsRow's soft row: secondary ink, and the tap says why. */
	.row[aria-disabled='true'],
	.btn[aria-disabled='true'] {
		cursor: not-allowed;
		color: var(--enc-color-text-secondary);
	}
</style>
