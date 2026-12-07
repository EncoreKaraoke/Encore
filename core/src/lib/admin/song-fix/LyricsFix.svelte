<!-- A-12 §3 Song fix's left column: Which lyrics, Timing and Fix the words edit one draft, and Save the lyrics sends
  what changed in one PUT (§6, D-46); Discard puts the saved lyrics back.
  shortcut: no leave-while-dirty confirm or sessionStorage draft yet (§5 Dirty, §6 Draft safety); add them with AT-02/06. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { MAX_LYRICS_OFFSET_MS, type LibraryDetail, type LyricsSource } from '$lib/contract';
	import { t } from '$lib/copy/en-admin';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { lyricsEdit, type LyricsEdit } from '../lyrics';

	interface Props {
		lyrics: LibraryDetail['lyrics'];
		/** A save or a re-time is in flight: the draft is read-only. */
		busy: boolean;
		/** Why the last save was refused, under the button row (§5 Error saving). */
		refusal: string | null;
		onsave: (edit: LyricsEdit) => Promise<boolean>;
		/** Loads past the server's first lines, for Show all. */
		onall: () => void;
		/** Discard: the page clears the last refusal with the draft. */
		ondiscard: () => void;
	}
	let { lyrics, busy, refusal, onsave, onall, ondiscard }: Props = $props();
	const f = t.admin.songFix;
	/** §4: the first 50 line fields, then Show all. */
	const FIRST = 50;
	const SOURCES: readonly LyricsSource[] = ['lrclib', 'captions', 'asr'];

	let source = $state<LyricsSource | null>(null);
	let offsetMs = $state(0);
	let lines = $state<string[]>([]);
	let all = $state(false);
	let saving = $state(false);
	let rev: number | null = null;

	/** The saved lyrics as the draft; a re-read at the same rev (Show all) keeps what was typed. */
	function take(l: LibraryDetail['lyrics'], keep: boolean): void {
		const typed = keep ? lines : [];
		source = keep ? source : l.source;
		offsetMs = keep ? offsetMs : l.offsetMs;
		lines = l.lines.map((x, i) => typed[i] ?? x.text);
		rev = l.rev;
	}
	$effect.pre(() => {
		const l = lyrics;
		untrack(() => take(l, rev === l.rev));
	});

	const edit = $derived(lyricsEdit(lyrics, { source, offsetMs, lines }));
	const locked = $derived(busy || saving);
	/** Another source is picked: the server takes a source or lines, not both, so the lines are the saved ones. */
	const picking = $derived(!!source && source !== lyrics.source);
	function pick(s: LyricsSource): void {
		source = s;
		if (s !== lyrics.source) lines = lyrics.lines.map((x) => x.text);
	}
	const shown = $derived(all ? lines : lines.slice(0, FIRST));
	const candidates = $derived(SOURCES.filter((s) => lyrics.candidates.includes(s)));
	const empty = $derived(lyrics.lineCount === 0);

	async function save(): Promise<void> {
		if (!edit) return;
		saving = true;
		await onsave(edit);
		saving = false;
	}
	function showAll(): void {
		all = true;
		if (lyrics.lines.length < lyrics.lineCount) onall();
	}
</script>

{#if candidates.length}
	<SettingsGroup title={f.which.title} radiogroup={f.which.title}>
		{#each candidates as s (s)}
			<SettingsRow
				label={f.which[s]}
				helper={f.which[`${s}Help`]}
				disabled={locked}
				draft
				control={{
					kind: 'radio',
					group: 'lyrics-source',
					checked: source === s,
					onchange: async () => pick(s)
				}}
			/>
		{/each}
	</SettingsGroup>
{/if}

<SettingsGroup title={f.timing.title}>
	<SettingsRow
		label={f.timing.label}
		disabledReason={empty ? f.noLyrics : undefined}
		disabled={locked}
		draft
		control={{
			kind: 'stepper',
			value: offsetMs,
			min: -MAX_LYRICS_OFFSET_MS,
			max: MAX_LYRICS_OFFSET_MS,
			step: 100,
			format: (ms) => f.timing.value(ms / 100),
			decLabel: f.timing.earlier,
			incLabel: f.timing.later,
			onchange: async (ms) => void (offsetMs = ms)
		}}
	/>
</SettingsGroup>

<section class="grp" aria-labelledby="fw-title">
	<h3 id="fw-title">{f.words.title}</h3>
	<div class="card" data-part="words">
		{#if empty}
			<p class="note">{f.noLyrics}</p>
		{:else}
			{#each shown, i}
				<div class="field">
					<label for="ln{i}">{f.words.line(i + 1)}</label>
					<Input id="ln{i}" bind:value={lines[i]} readonly={locked || picking} maxlength={300} />
				</div>
			{/each}
			{#if !all && lyrics.lineCount > FIRST}
				<Button variant="quiet" size="mini" onclick={showAll}>{f.words.showAll(lyrics.lineCount)}</Button>
			{/if}
		{/if}
	</div>
</section>

<div class="btns" data-part="save-row">
	<Button
		disabled={!edit || locked}
		disabledReason={edit ? undefined : f.changeToSave}
		loading={saving}
		loadingLabel={f.saving}
		onclick={() => void save()}><Check aria-hidden="true" />{f.save}</Button
	>
	{#if edit && !saving}
		<Button variant="quiet" onclick={() => (take(lyrics, false), ondiscard())}>{f.discard}</Button>
	{/if}
</div>
{#if refusal}<p class="refusal" role="alert">{refusal}</p>{/if}

<style>
	/* SettingsGroup's own title and card, for a card of fields rather than rows. */
	.grp {
		display: grid;
		gap: var(--enc-space-xs);
	}
	h3 {
		margin: var(--enc-space-xs) 0 0;
		padding: 0 var(--enc-space-base);
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's admin `.card` and `.field` (admin.css). */
	.card {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.note {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.field {
		display: grid;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	/* The admin's `.inp` (admin.css): a pill on the raised fill. */
	.field :global(input.encore-field) {
		min-height: var(--enc-size-tap);
		padding-inline: var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
	}
	.field label {
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	/* §3: the row sticks above the keyboard while a line field has focus, and stays put while the tap on Save moves
	   focus onto it (else it drops back into the flow under the tap). */
	.grp:focus-within + .btns,
	.btns:focus-within {
		position: sticky;
		bottom: var(--dock-h, 0rem);
		padding-block: var(--enc-space-xs);
		background: var(--enc-color-bg);
	}
	.refusal {
		margin: 0;
		color: var(--enc-color-text-error);
	}
</style>
