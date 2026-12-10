<!-- A-12 §3 Song fix's left column: Which lyrics, Timing and Fix the words edit one draft, and Save the lyrics sends
  what changed in one PUT (§6, D-46); Discard puts the saved lyrics back. While the draft differs, leaving asks first
  (§5 Dirty) and the draft is kept in sessionStorage, so a sign-in after the session ran out brings it back (§6 Draft
  safety, ADM-SH-13). -->
<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { dropDraft, stashDraft, takeDraft } from '../draft';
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
		/** The page's path: the draft's sessionStorage key. */
		route: string;
		/** A save or a re-time is in flight: the draft is read-only. */
		busy: boolean;
		/** Why the last save was refused, under the button row (§5 Error saving). */
		refusal: string | null;
		/** §7 `409 stale`: the refusal's Reload, which reads the other admin's lyrics over the draft. */
		onreload?: () => void;
		/** ADM-SH-21: why Save is off while the box is unreachable. */
		off?: string;
		onsave: (edit: LyricsEdit) => Promise<boolean>;
		/** Loads past the server's first lines, for Show all. */
		onall: () => void;
		/** Discard: the page clears the last refusal with the draft. */
		ondiscard: () => void;
	}
	let { lyrics, route, busy, refusal, onreload, off, onsave, onall, ondiscard }: Props = $props();
	const f = t.admin.songFix;
	/** §4: the first 50 line fields, then Show all. */
	const FIRST = 50;
	const SOURCES: readonly LyricsSource[] = ['lrclib', 'captions', 'asr'];

	let source = $state<LyricsSource | null>(null);
	let offsetMs = $state(0);
	let lines = $state<string[]>([]);
	let all = $state(false);
	let saving = $state(false);
	/** A song with no lines: the pasted sheet as typed; `lines` is its non-blank lines. */
	let pasted = $state('');
	function paste(text: string): void {
		pasted = text;
		lines = text
			.split('\n')
			.map((l) => l.trim())
			.filter(Boolean);
	}
	let rev: number | null = null;

	interface Draft {
		rev: number;
		source: LyricsSource | null;
		offsetMs: number;
		lines: string[];
	}

	/** The saved lyrics as the draft; a re-read at the same rev (Show all) keeps what was typed. The first read takes
	 *  a kept draft back when it was made on these same lyrics (another rev would only be refused as stale). */
	function take(l: LibraryDetail['lyrics'], keep: boolean): void {
		const kept = rev === null ? takeDraft<Draft>(route) : null;
		const back = kept?.rev === l.rev ? kept : null;
		const typed = keep ? lines : (back?.lines ?? []);
		source = keep ? source : back ? back.source : l.source;
		offsetMs = keep ? offsetMs : back ? back.offsetMs : l.offsetMs;
		// A song with no lines keeps what was pasted (#3544).
		lines = l.lines.length ? l.lines.map((x, i) => typed[i] ?? x.text) : [...typed];
		pasted = lines.join('\n');
		rev = l.rev;
		if (back) toast.info(t.admin.common.draftRestored, { durationMs: 4000 });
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

	// §6 Draft safety: kept 500 ms after the last change, gone once nothing differs. What is still waiting is written
	// when the page goes (a session lost mid-typing) and before a save (whose 401 leaves at once).
	let pending: Draft | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	function flush(): void {
		clearTimeout(timer);
		if (pending) stashDraft(route, pending);
		pending = null;
	}
	$effect(() => {
		const d = edit ? { rev: lyrics.rev, source, offsetMs, lines: $state.snapshot(lines) } : null;
		untrack(() => {
			clearTimeout(timer);
			pending = d;
			if (d) timer = setTimeout(flush, 500);
			else dropDraft(route);
		});
	});
	onDestroy(flush);

	let away = false;
	/** The page is going on purpose (Leave, or the song was deleted): the draft goes with it. */
	export function forget(): void {
		away = true;
		clearTimeout(timer);
		pending = null;
		dropDraft(route);
	}

	// §5 Dirty: a link or Back while the draft differs asks first; a reload or a closed tab gets the browser's own
	// question. A-04 after a lost session is let through, the draft kept.
	let asking = $state<(() => void) | null>(null);
	beforeNavigate((nav) => {
		if (!edit || away) return;
		if (nav.type === 'leave') return nav.cancel();
		if (nav.to?.url.pathname === '/admin/sign-in') return;
		nav.cancel();
		// Back while asking is Cancel.
		if (asking) return void (asking = null);
		const to = nav.to?.url;
		const delta = nav.type === 'popstate' ? nav.delta : undefined;
		asking = () => {
			forget();
			if (delta) history.go(delta);
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the URL SvelteKit was already taking
			else if (to) void goto(to);
		};
	});

	async function save(): Promise<void> {
		if (!edit) return;
		saving = true;
		flush();
		await onsave(edit);
		saving = false;
	}
	function showAll(): void {
		all = true;
		if (lyrics.lines.length < lyrics.lineCount) onall();
	}
</script>

{#if candidates.length}
	<SettingsGroup title={f.which.title} radiogroup={f.which.title} level={2}>
		{#each candidates as s (s)}
			<SettingsRow
				label={f.which[s]}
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

<SettingsGroup title={f.timing.title} level={2}>
	<SettingsRow
		label={f.timing.label}
		disabledReason={empty ? (candidates.length ? f.noLyrics : f.noLyricsNoSource) : undefined}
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

<section class="grp" aria-labelledby="fw-title" data-part="words-group">
	<h2 id="fw-title">{f.words.title}</h2>
	<div class="card" data-part="words">
		{#if empty}
			<p class="note" data-part="why">{f.words.why[lyrics.note ?? 'none']}</p>
			<div class="field">
				<label for="paste">{f.words.paste}</label>
				<textarea
					id="paste"
					rows="8"
					value={pasted}
					placeholder={f.words.pasteHint}
					readonly={locked || picking}
					oninput={(e) => paste(e.currentTarget.value)}></textarea>
			</div>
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
	<!-- Nothing to save: lean P3, the reason is a toast on a tap, not a line beside the button. -->
	<Button
		disabled={!edit || locked || Boolean(off)}
		disabledReason={off ?? (edit ? undefined : f.changeToSave)}
		reasonToast={!off}
		loading={saving}
		loadingLabel={f.saving}
		onclick={() => void save()}><Check aria-hidden="true" />{f.save}</Button
	>
	{#if edit && !saving}
		<Button variant="quiet" onclick={() => (take(lyrics, false), ondiscard())}>{f.discard}</Button>
	{/if}
</div>
{#if refusal}
	<p class="refusal" role="alert">
		{refusal}
		{#if onreload}<Button variant="quiet" size="mini" onclick={onreload}>{f.reload}</Button>{/if}
	</p>
{/if}

<Confirm
	open={!!asking}
	title={f.leave.title}
	body={f.leave.body}
	confirmLabel={f.leave.yes}
	onconfirm={async () => asking?.()}
	oncancel={() => (asking = null)}
/>

<style>
	/* SettingsGroup's own title and card, for a card of fields rather than rows. */
	.grp {
		display: grid;
		gap: var(--enc-space-xs);
	}
	h2 {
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
	/* #4608: the save row sticks over the page's foot while a line has focus, so the page's scroll padding leaves room
	   for it (its button, its padding and the dock under it, plus a gap), and a focused line is scrolled clear of it.
	   On the document, not a margin on the field: focus only scrolls a field the viewport cuts, and one under the row
	   is in the viewport. */
	:global(html:has([data-part='words-group']:focus-within + [data-part='save-row'])) {
		scroll-padding-bottom: calc(
			var(--dock-h, 0rem) + var(--enc-size-tap) + 2 * var(--enc-space-xs) + var(--enc-space-xs)
		);
	}
	.field :global(input.encore-field) {
		min-height: var(--enc-size-tap);
		padding-inline: var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-control);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
	}
	/* The paste: the same raised fill and line as a line field, a rounded box for many lines. */
	textarea {
		min-height: calc(var(--enc-size-tap) * 3);
		padding: var(--enc-space-sm) var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		resize: vertical;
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
