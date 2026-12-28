<!-- ENC-NGW-008 (wide.md spot-song-report, spot-now-report): G-10's Report as a centre page on the canvas, in place of
  the 546px dialog. Titled by the song, or "Report a problem" when Now opened it; the body and the send are the
  sheet's (ReportState, ReportFields). Sent, it thanks you and Done goes back; from Now, straight back (ENC-NGNOW-007). -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import { Button } from '$lib/components/ui/button';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { goto } from '$app/navigation';
	import { toast } from '$lib/components/enc/toast/toast';
	import ReportFields from './ReportFields.svelte';
	import { ReportState } from './report-state.svelte';

	let { id, fromNow = false }: { id: string; fromNow?: boolean } = $props();
	const r = t.song.report;
	const report = new ReportState(() => id);
	const parent = $derived(fromNow ? resolve('/now') : resolve('/(client)/song/[mediaId]', { mediaId: id }));
	// Sent, the page says so in its title, as the sheet does.
	const title = $derived(
		report.outcome === 'sent' ? r.sentTitle : fromNow ? t.song.page.report : (report.named?.title ?? r.title)
	);

	function done(): void {
		if (hasAppEntryBefore()) history.back();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `parent` is resolved above
		else void goto(parent, { replaceState: true });
	}
	// AT-NOW-14 (now-report): from Now, Send goes back to Now, the thanks a toast there.
	$effect(() => {
		if (!fromNow || report.outcome !== 'sent') return;
		// The toast's own state isn't this effect's: read inside, it would re-run and toast twice.
		untrack(() => {
			toast.info(r.sentLead);
			done();
		});
	});
</script>

<EncPushPage title={title} parent={parent}>
	<div class="stack" data-region="report-page">
		{#if report.outcome === 'sent'}
			<Alert variant="ok" role="status" data-plate="sent">
				<Check aria-hidden="true" />
				<AlertDescription><b>{r.sentLead}</b></AlertDescription>
			</Alert>
			<Button block onclick={done}>{t.room.addScreen.done}</Button>
		{:else}
			<ReportFields report={report} />
			<Button
				block
				loading={report.sending}
				loadingLabel={r.sending}
				disabled={!report.reason || report.sending}
				disabledReason={report.reason ? undefined : r.pickFirst}
				onclick={() => void report.send()}
				><Check aria-hidden="true" />{report.outcome === 'failed' ? t.state.tryAgain : r.send}</Button
			>
		{/if}
	</div>
</EncPushPage>

<style>
	.stack {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-base);
		color: var(--enc-color-text-primary);
		line-height: var(--enc-font-line-height-body);
	}
</style>
