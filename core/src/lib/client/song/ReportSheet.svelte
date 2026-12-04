<!-- G-10 Report a lyrics problem (D-29): in the song sheet's place at `/song/[mediaId]/report`. Pick what's wrong (a
  radio group, one tab stop, arrows move), add a note if you like, send it to the box's admin. Sent (or already sent,
  409) thanks you and offers Done; a failure, offline included, keeps the note and offers Try again. It is not an
  own-line op, so it never waits offline (§5). -->
<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { ApiError, ApiOk, SongDetail } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { REASONS, reportBody, sentFrom, type Reason } from './report';

	let { id, onclose }: { id: string; onclose: () => void } = $props();
	const r = t.song.report;

	// The sub line names the song: the store's copy when it has one, else the detail's (D-36).
	let named = $state<{ title: string; artist: string } | null>(null);
	$effect(() => {
		const asked = id;
		const known = party.songs.get(asked);
		if (known) named = { title: known.title, artist: known.artist };
		else
			void fetch(`/api/songs/${encodeURIComponent(asked)}`)
				.then((res) => res.json() as Promise<ApiOk<SongDetail> | ApiError>)
				.then((b) => {
					if (b.ok && asked === id) named = { title: b.data.song.title, artist: b.data.song.artist };
				})
				.catch(() => {});
	});

	let reason = $state<Reason | null>(null);
	let note = $state('');
	let sending = $state(false);
	let outcome = $state<'sent' | 'failed' | null>(null);
	const noteId = $props.id();

	let group = $state<HTMLElement | null>(null);
	/** Arrows move and select (a radio group, §6); the group is one tab stop. */
	function onKey(e: KeyboardEvent): void {
		const step =
			e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
		if (!step) return;
		e.preventDefault();
		const at = reason ? REASONS.indexOf(reason) : -1;
		pick(REASONS[(at + step + REASONS.length) % REASONS.length]!);
		void tick().then(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
	}
	function pick(next: Reason): void {
		reason = next;
		if (outcome === 'failed') outcome = null;
	}

	async function send(): Promise<void> {
		if (!reason || sending) return;
		// Offline it fails at once to its plate (§5): a report never waits on the phone.
		if (party.connection !== 'online') {
			outcome = 'failed';
			return;
		}
		sending = true;
		const ctl = new AbortController();
		const timer = setTimeout(() => ctl.abort(), 10_000);
		try {
			const res = await fetch(`/api/songs/${encodeURIComponent(id)}/lyrics-report`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(reportBody(reason, note)),
				signal: ctl.signal
			});
			outcome = sentFrom(res.status) ? 'sent' : 'failed';
		} catch {
			outcome = 'failed';
		} finally {
			clearTimeout(timer);
			sending = false;
		}
	}
</script>

<ResponsiveSheet
	open={true}
	title={outcome === 'sent' ? r.sentTitle : r.title}
	subtitle={named ? r.sub(named.title, named.artist) : undefined}
	size="tall"
	data-ui="enc"
	data-region="report-sheet"
	onclose={onclose}
>
	{#if outcome === 'sent'}
		<Alert variant="ok" role="status" data-plate="sent">
			<Check aria-hidden="true" />
			<AlertDescription><b>{r.sentLead}</b>{r.sentPlate}</AlertDescription>
		</Alert>
		<p class="small">{r.sentNote}</p>
	{:else}
		<p class="intro">{r.intro}</p>
		<div class="picks" role="radiogroup" aria-label={r.group} bind:this={group} tabindex="-1" onkeydown={onKey}>
			{#each REASONS as k (k)}
				{@const on = reason === k}
				<button
					type="button"
					role="radio"
					class="pick"
					aria-checked={on}
					tabindex={on || (!reason && k === REASONS[0]) ? 0 : -1}
					onclick={() => pick(k)}
				>
					<span class="dot" aria-hidden="true"
						>{#if on}<Check />{/if}</span
					>{r.reason[k]}
				</button>
			{/each}
		</div>
		<div class="field">
			<label for={noteId}>{r.noteLabel} <small>{r.noteOptional}</small></label>
			<textarea
				id={noteId}
				bind:value={note}
				maxlength="140"
				rows="2"
				placeholder={r.notePlaceholder}
				aria-describedby={`${noteId}-help`}
				readonly={sending}></textarea>
			<p id={`${noteId}-help`} class="small">{r.noteHelp}</p>
		</div>
		{#if outcome === 'failed'}
			<Alert variant="error" role="alert" data-plate="failed">
				<AlertIcon aria-hidden="true" />
				<AlertTitle>{r.failTitle}</AlertTitle>
				<AlertDescription>{r.failBody}</AlertDescription>
			</Alert>
		{/if}
	{/if}

	{#snippet footer()}
		{#if outcome === 'sent'}
			<Button variant="primary" size="action" block onclick={onclose}>{r.done}</Button>
		{:else}
			<Button
				variant="primary"
				size="action"
				block
				loading={sending}
				loadingLabel={r.sending}
				disabled={!reason || sending}
				disabledReason={reason ? undefined : r.pickFirst}
				onclick={() => void send()}>{outcome === 'failed' ? t.state.tryAgain : r.send}</Button
			>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.intro,
	.small {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.small {
		font-size: var(--enc-font-size-phone-small);
	}
	.picks {
		display: grid;
		gap: var(--enc-space-2xs);
		outline: none;
	}
	/* A pick row (§3): a row's height, round check, the picked one lit. */
	.pick {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-row);
		padding: 0 var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.pick[aria-checked='true'] {
		border-color: var(--enc-color-accent-add);
	}
	.dot {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
	}
	.pick[aria-checked='true'] .dot {
		background: var(--enc-color-accent-add);
		border-color: var(--enc-color-accent-add);
		color: var(--enc-color-text-on-neon);
	}
	.dot :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.field {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	label {
		font-weight: var(--enc-font-weight-bold);
	}
	label small {
		font-weight: normal;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: calc(var(--enc-size-tap) * 2);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-body);
	}
</style>
