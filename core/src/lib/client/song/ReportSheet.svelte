<!-- G-10 Report a lyrics problem (D-29): in the song sheet's place at `/song/[mediaId]/report`. Pick what's wrong (a
  radio group, one tab stop, arrows move), add a note if you like, send it to the box's admin. Sent (or already sent,
  409) thanks you and offers Done; a failure, offline included, keeps the note and offers Try again. It is not an
  own-line op, so it never waits offline (§5). The canvas has it as a centre page instead (ReportPage). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import ReportFields from './ReportFields.svelte';
	import { ReportState } from './report-state.svelte';

	// `line`: the lyric line on screen when the guest opened this from their song (/turn); sent, never shown.
	let { id, line = null, onclose }: { id: string; line?: string | null; onclose: () => void } = $props();
	const r = t.song.report;
	const report = new ReportState(
		() => id,
		() => line
	);
</script>

<ResponsiveSheet
	open={true}
	title={report.outcome === 'sent' ? r.sentTitle : r.title}
	subtitle={report.sub}
	size="tall"
	data-region="report-sheet"
	onclose={onclose}
>
	<!-- The body's column (app.css `.sbody`): `gap-base` between its parts, in the page's own ink. -->
	<div class="stack">
		{#if report.outcome === 'sent'}
			<Alert variant="ok" role="status" data-plate="sent">
				<Check aria-hidden="true" />
				<AlertDescription><b>{r.sentLead}</b></AlertDescription>
			</Alert>
		{:else}
			<ReportFields report={report} />
		{/if}
	</div>

	{#snippet footer()}
		{#if report.outcome === 'sent'}
			<SheetActions primary={{ label: t.room.addScreen.done, onclick: onclose }} />
		{:else}
			<!-- The reason sits centred under Send (app.css `.reason`). -->
			<div class="send">
				<SheetActions
					primary={{
						label: report.outcome === 'failed' ? t.state.tryAgain : r.send,
						icon: Check,
						loading: report.sending,
						loadingLabel: r.sending,
						disabled: !report.reason || report.sending,
						disabledReason: report.reason ? undefined : r.pickFirst,
						onclick: () => void report.send()
					}}
				/>
			</div>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	/* Wide, Report is the prototype's tall sheet over Discover, whose `.layer` keeps a 2xl margin and no Now strip:
	  92 % of the room inside that margin, not the shared tall rule's room above the strip. */
	:global([data-enc-sheet='wide'][data-size='tall'][data-region='report-sheet']) {
		height: calc((100dvh - 2 * var(--enc-space-2xl)) * 0.92);
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-base);
		color: var(--enc-color-text-primary);
		line-height: var(--enc-font-line-height-body);
	}
	.send {
		display: grid;
		gap: var(--enc-space-xs);
		text-align: center;
		text-wrap: pretty;
	}
</style>
