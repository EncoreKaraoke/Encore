<script lang="ts">
	// The host fixes the words in place (proposal 32, PR 2). The save and its refusal toast are the caller's, as with
	// LyricsReselect; the read of the words is this control's. See docs/FRONTEND.md#the-song-page.
	import Icon from '$lib/ui/Icon.svelte';
	import { toast } from '$lib/ui/toast';
	import { Button } from '$lib/components/ui/button';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { draftLines, editableLines } from '$lib/lyrics-words';

	let {
		lyricsRef,
		words,
		pending = false,
		onsave
	}: {
		/** The document on screen, which the box starts from. */
		lyricsRef: string;
		/** The host's saved words (`lyricsOverrideText`), which win: `lyricsRef` names the old document until the
		 *  re-time lands. */
		words?: string;
		/** A re-time is running, so a save now would cancel it. */
		pending?: boolean;
		/** FALSE when the server refused, so the box and its edits stay. */
		onsave: (lines: { text: string }[]) => Promise<boolean>;
	} = $props();

	let editing = $state(false);
	let draft = $state('');
	let loading = $state(false);
	let field = $state<HTMLTextAreaElement | null>(null);
	let opener = $state<HTMLButtonElement | null>(null);
	let backToOpener = false;
	$effect(() => field?.focus());
	$effect(() => {
		if (opener && backToOpener) {
			backToOpener = false;
			opener.focus();
		}
	});

	/** Open on the host's words, else the document on screen, read fresh. A failed read stays closed: an empty box
	 *  saved would replace every line. */
	async function open() {
		loading = true;
		const lines = words
			? words.split('\n')
			: await fetch(`/media/${lyricsRef}`)
					.then((r) => (r.ok ? r.json() : Promise.reject()))
					.then(editableLines)
					.catch(() => null);
		loading = false;
		if (!lines?.length) {
			toast.error("Couldn't load the words", { duration: 4000 });
			return;
		}
		draft = lines.join('\n');
		editing = true;
	}
	function close() {
		editing = false;
		backToOpener = true;
	}
	async function save() {
		const lines = draftLines(draft);
		if (lines.length && (await onsave(lines))) close();
	}
</script>

{#if editing}
	<div class="words-edit">
		<Textarea bind:ref={field} bind:value={draft} rows={10} aria-label="Words, one line per row" />
		<div class="words-acts">
			<Button data-act="save" disabled={pending || !draft.trim()} onclick={save}>Save</Button>
			<Button data-act="cancel" variant="outline" onclick={close}>Cancel</Button>
		</div>
	</div>
{:else}
	<button class="words-open" bind:this={opener} disabled={loading} aria-busy={loading || undefined} onclick={open}>
		<Icon name="chevron-right" /> Edit words
	</button>
{/if}

<style>
	/* LyricsReselect's "Paste my own" key, so the two read as one family. */
	.words-open {
		display: flex;
		align-items: center;
		gap: var(--space-2xs);
		min-height: var(--tap);
		background: none;
		border: none;
		color: var(--ink-dim);
		font: inherit;
		padding: var(--space-2xs) 0;
		cursor: pointer;
	}
	.words-edit > :global([data-slot='textarea']) {
		margin-top: var(--space-xs);
	}
	.words-acts {
		display: flex;
		gap: var(--space-xs);
		margin-top: var(--space-xs);
	}
</style>
