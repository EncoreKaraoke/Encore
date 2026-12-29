<!-- G-10 Report's body, for the sheet and the canvas's centre page (ENC-NGW-008): what's wrong (a radio group, one
  tab stop, arrows move), a note if you like, and the failure plate, which keeps the note. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import TickRow from '$lib/components/enc/tick-row/TickRow.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import { REASONS } from './report';
	import type { ReportState } from './report-state.svelte';

	let { report }: { report: ReportState } = $props();
	const r = t.song.report;
	const noteId = $props.id();

	let group = $state<HTMLElement | null>(null);
	function onKey(e: KeyboardEvent): void {
		if (!report.step(e.key)) return;
		e.preventDefault();
		void tick().then(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
	}
</script>

<p class="intro">{r.intro}</p>
<div class="picks" role="radiogroup" aria-label={r.group} bind:this={group} tabindex="-1" onkeydown={onKey}>
	{#each REASONS as k (k)}
		{@const on = report.reason === k}
		<!-- The prototype's `.pick`: the reason in bold, its round check at the row's end. -->
		<TickRow
			kind="radio"
			on={on}
			tabindex={on || (!report.reason && k === REASONS[0]) ? 0 : -1}
			onclick={() => report.pick(k)}
		>
			<b class="lbl">{r.reason[k]}</b>
		</TickRow>
	{/each}
</div>
<div class="field">
	<label for={noteId}>{r.noteLabel} <small>{r.noteOptional}</small></label>
	<textarea
		id={noteId}
		bind:value={report.note}
		maxlength="140"
		rows="2"
		placeholder={r.notePlaceholder}
		readonly={report.sending}></textarea>
</div>
{#if report.outcome === 'failed'}
	<Alert variant="error" role="alert" data-plate="failed">
		<AlertIcon aria-hidden="true" />
		<AlertTitle>{r.failTitle}</AlertTitle>
		<AlertDescription>{r.failBody}</AlertDescription>
	</Alert>
{/if}

<style>
	.intro {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.picks {
		display: grid;
		gap: var(--enc-space-2xs);
		outline: none;
	}
	/* A pick row (§3, app.css `.pick`, the kit's TickRow): the reason in bold, its round check at the end. */
	.lbl {
		flex: 1;
		min-width: 0;
	}
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	label {
		font-weight: var(--enc-font-weight-bold);
	}
	/* app.css `textarea.inp`: body type, semibold, snug, `base` in from its sides. */
	textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: calc(var(--enc-size-tap) * 2);
		padding: var(--enc-space-sm) var(--enc-space-base);
		border: var(--enc-border-line) solid var(--enc-color-border-control);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-phone-body);
		font-weight: var(--enc-font-weight-semibold);
		line-height: var(--enc-font-line-height-snug);
		resize: vertical;
	}
	textarea::placeholder {
		color: var(--enc-color-text-secondary);
		opacity: 1;
	}
</style>
