<!-- C-09 Add a screen (C9 ResponsiveSheet, C14 QrBlock): the code another TV or tablet scans to join this room's
  screens, waiting until one does. Copy link flashes "Link copied" for 2 s; a new screen turns the plate green with
  "{name} is on". A box that phones can't reach shows the join check's sentence and Ask {admin} (D-14). The screen opens
  it (shallow, AR-32); every close is `onclose`, which goes back. See docs/FRONTEND.md#c-09-add-a-screen. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { durations } from '$lib/design/tokens';
	import type { Screen } from '$lib/contract';
	import type { ScreenInvite } from '$lib/contract/screens';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import QrBlock from '$lib/components/enc/qr/QrBlock.svelte';
	import { Button } from '$lib/components/ui/button';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Alert, AlertDescription } from '$lib/components/ui/alert';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { plateState, shownAddress } from './add-screen';

	interface Props {
		open: boolean;
		/** Null until the first invite lands. */
		invite: ScreenInvite | null;
		/** The invite request failed (`internal`). */
		failed: boolean;
		/** A screen that joined after the sheet opened. */
		joined: Screen | null;
		/** D-13: the `join` check is not ready. */
		joinBad: boolean;
		/** The box admin's first name, for Ask {admin}. */
		admin: string | undefined;
		offline: boolean;
		onclose: () => void;
		onretry: () => void;
		onask: () => void;
		/** "Screens" in the after-success line: C-08 in the sheet's place. */
		onscreens: () => void;
		/** Swappable so the gallery copies nowhere. */
		copy?: (text: string) => Promise<void>;
	}
	let {
		open,
		invite,
		failed,
		joined,
		joinBad,
		admin,
		offline,
		onclose,
		onretry,
		onask,
		onscreens,
		copy = (text) => navigator.clipboard.writeText(text)
	}: Props = $props();

	const a = t.room.addScreen;
	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	const plate = $derived(plateState({ invite, joined, copied, joinBad }));

	async function onCopy(): Promise<void> {
		if (!invite) return;
		try {
			await copy(invite.url);
		} catch {
			// A browser that refuses the clipboard: say so; the code on the plate still works.
			return void toast.fail(a.copyFailed);
		}
		copied = true;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copied = false), durations.done);
	}
	$effect(() => () => clearTimeout(copiedTimer));

	function toScreens(e: MouseEvent): void {
		e.preventDefault();
		onscreens();
	}
</script>

<ResponsiveSheet open={open} title={a.title} size="auto" onclose={onclose} data-ui="enc" data-screen="C-09">
	<div class="body" data-region="sheet-body">
		{#if offline}<p class="small" role="status">{t.state.offlineLine}</p>{/if}
		<p>{a.intro}</p>
		{#if failed && !invite}
			<Alert variant="error" data-invite-failed>
				<AlertIcon aria-hidden="true" />
				<AlertDescription>{t.state.couldntSave}</AlertDescription>
			</Alert>
			<Button variant="quiet" size="tap" onclick={onretry} data-retry>{t.state.tryAgain}</Button>
		{:else}
			<div data-region="qr">
				<QrBlock
					url={invite?.url ?? ''}
					code={invite?.code ?? ''}
					address={invite ? shownAddress(invite.url) : ''}
					state={plate}
					caption={a.caption}
					waiting={a.waiting}
					successLabel={joined ? a.on(joined.name ?? a.unnamed) : undefined}
					oncopy={() => void onCopy()}
				/>
			</div>
		{/if}
		{#if joined}
			<p class="small" data-next>
				{a.next.lead}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- shortcut: /room/screens is C-08's route (#2754), not on main yet, so resolve() cannot type it. -->
				<a href="/room/screens" onclick={toScreens} data-screens-link>{a.next.link}</a>{a.next.end}
			</p>
		{:else if joinBad}
			<Alert variant="error" data-box-problem>
				<AlertIcon aria-hidden="true" />
				<AlertDescription>{t.room.check.join.not}</AlertDescription>
			</Alert>
			<Button variant="quiet" size="tap" onclick={onask} data-ask>{a.ask(admin ?? t.box.adminWho())}</Button>
		{/if}
	</div>
	{#snippet footer()}
		<div data-region="sheet-foot">
			<Button variant="primary" size="action" block onclick={onclose} data-done>
				<Check aria-hidden="true" />{a.done}
			</Button>
		</div>
	{/snippet}
</ResponsiveSheet>

<style>
	/* The prototype's sheet body gap (`.sbody`). */
	.body {
		display: grid;
		gap: var(--enc-space-base);
		justify-items: start;
	}
	.body > :global(*) {
		max-width: 100%;
	}
	[data-region='qr'] {
		width: 100%;
	}
	p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.small {
		font-size: var(--enc-font-size-phone-small);
	}
	/* A tap target (C-BTN) inside the sentence: padded out to the tap size, the padding taken back by the margin, so the
	   line keeps its height. */
	[data-screens-link] {
		display: inline-block;
		padding-block: calc((var(--enc-size-tap) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap)) / 2);
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}
</style>
