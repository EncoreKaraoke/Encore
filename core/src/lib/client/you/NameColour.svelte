<!-- G-30 Name and colour (/you/name): your name (1–16) and colour slot, saved together with `PATCH /api/me` (D-34).
  Any slot can be picked, held or not (R9); a held one says who has it too. Not optimistic and never queued offline:
  the name can be refused. Save returns to the /you it came from (or replaces this entry with /you), so Back never
  loops You → Name → You (AR-30).
  shortcut: D-32's `?state=save-fails` isn't a registered fixture state yet; a real failed save shows the same toast. -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { SLOT_WORDS } from '$lib/copy/kit';
	import { NAME_MAX, type MeView, type Slot } from '$lib/party/phone-view';
	import { nameDraft } from './name-draft.svelte';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { offlineNow } from '$lib/party/connection-banner.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import { toast } from '$lib/components/enc/toast/toast';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SlotPicker from '$lib/components/enc/singer/SlotPicker.svelte';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { pushSplit } from '$lib/client/shell/push/push-split';

	const k = t.you.name;
	const YOU = '/you';

	// A typed or picked draft is the guest's: a `me.patch` from another of their phones only fills an untouched one.
	const draft = nameDraft(() => party.me);
	let saving = $state(false);
	let taken = $state<string | null>(null);
	let field = $state<HTMLInputElement | null>(null);

	const offline = $derived(offlineNow(party.connection));
	/** First names by slot, for everyone else here or away tonight (D-20); a slot several hold names the last of
	 *  them in join order, as the prototype does. */
	const holders = $derived.by(() => {
		const out: Partial<Record<Slot, string>> = {};
		for (const p of party.people.values())
			if (p.singerId !== party.me?.singerId && (p.here || p.away)) out[p.slot] = p.firstName;
		return out;
	});
	const preview = $derived.by(() => {
		const me = party.me ? party.personView(party.me.singerId) : null;
		if (!me) return null;
		const shown = draft.name.trim() || t.singer.you;
		return { ...me, name: shown, firstName: shown, slot: draft.slot };
	});

	// Back: the entry before when it is /you or Profile's hero (ENC-NGSET-011), else /you in this one's place (§6).
	let fromYou = false;
	afterNavigate((nav) => {
		fromYou = nav.type !== 'enter' && [YOU, '/profile'].includes(nav.from?.url.pathname ?? '');
	});
	// In Profile's right pane (ENC-NGSET-015) the split brings the heading, Back and focus, and Save lands on Profile.
	const split = pushSplit();
	$effect(() => {
		if (split) split.title = k.title;
	});
	function back(): void {
		if (split) void goto(resolve('/profile'));
		else if (fromYou && hasAppEntryBefore()) history.back();
		else void goto(resolve(YOU), { replaceState: true });
	}

	onMount(() => {
		if (!split) focusPageHeading();
	});

	/** The holder's own spelling for "{name}'s taken", matched as the server does: trimmed, any case. */
	const holderOf = (typed: string) =>
		[...party.people.values()].find((p) => p.name.trim().toLowerCase() === typed.toLowerCase())?.name ?? typed;

	async function save(): Promise<void> {
		if (saving || offline || !party.me) return;
		const trimmed = draft.name.trim();
		// §5: an empty name sends nothing and puts your name back.
		if (!trimmed) {
			draft.name = party.me.name;
			return;
		}
		saving = true;
		const res = await api.patch<MeView>('/api/me', { name: trimmed, slot: draft.slot });
		saving = false;
		if (res.ok) {
			toast.info(k.saved(res.data.name ?? trimmed), { icon: Check });
			// Back to the /you entry we came from, else /you in this one's place: either way one /you, so Back from it
			// reaches the page before You (AT-03).
			back();
			return;
		}
		if (res.code === 'duplicate') {
			taken = holderOf(trimmed);
			await tick();
			field?.focus();
			return;
		}
		toast.fail(res.code === 'rate_limited' ? t.errors.rate_limited : t.state.couldntSave);
	}
</script>

<svelte:element this={split ? 'div' : 'main'} data-screen="G-30" class="g30" class:in-split={split}>
	{#if !split}
		<div class="top" data-region="page-header">
			<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button
			>
			<h1 tabindex="-1">{k.title}</h1>
		</div>
		<ScreenBanner />
	{/if}

	<form
		class="form"
		novalidate
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<div class="field" data-region="name-field">
			<label for="nm2">{t.join.name.label}</label>
			<input
				id="nm2"
				bind:this={field}
				bind:value={draft.name}
				maxlength={NAME_MAX}
				autocomplete="nickname"
				enterkeyhint="done"
				aria-invalid={taken !== null || undefined}
				aria-describedby={taken !== null ? 'nmErr' : undefined}
				oninput={() => {
					draft.touched = true;
					taken = null;
				}}
			/>
			{#if taken !== null}
				<Alert variant="error" role="alert" id="nmErr" data-plate="error"
					><AlertIcon aria-hidden="true" />
					<AlertTitle>{k.takenTitle(taken)}</AlertTitle>
					<AlertDescription>{k.takenBody(taken)}</AlertDescription>
				</Alert>
			{/if}
		</div>

		<div class="colours" data-region="colours">
			<p class="ctlab">{t.join.colour.group}</p>
			<SlotPicker
				bind:value={draft.slot}
				words={SLOT_WORDS}
				taken={holders}
				initial={draft.name.trim() || t.singer.you}
				named
				onchange={() => (draft.touched = true)}
			/>
		</div>

		{#if preview}
			<div class="preview" data-region="preview">
				<SingerChip person={preview} size="lg" />
			</div>
		{/if}

		<!-- Save keeps the field's focus on press: a blur shows the Now bar again (C-NOW-03), which moves the pinned
		  Save up by its height before the tap ends, and the tap would miss. -->
		<div class="actions" data-region="actions">
			<Button
				type="submit"
				variant="primary"
				size="action"
				block
				loading={saving}
				loadingLabel={t.state.saving}
				offline={offline}
				onmousedown={(e: MouseEvent) => e.preventDefault()}><Check aria-hidden="true" />{k.save}</Button
			>
		</div>
	</form>
</svelte:element>

<style>
	.g30 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) 0;
		min-width: 0;
		/* The page fills the screen above the Now bar, so Save sits at its foot (the prototype's `.go`). */
		min-height: calc(100dvh - var(--dock-h, 0rem));
	}
	/* Tablet: one settings column, 1.8 phones of content inside its gutters, centred (§3). Wide: at the content
	   column's left edge. */
	@media (width >= 37.5em) {
		.g30 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.g30 {
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-xl) * 2);
			margin-inline: 0;
			padding-inline: var(--enc-space-xl);
		}
	}
	/* In Profile's right pane: the pane brings the gutters and width, and Save follows the form. */
	.g30.in-split {
		max-width: none;
		min-height: 0;
		margin-inline: 0;
		padding: 0;
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
	}
	/* 320: the title steps down, as on You (G-29). */
	@media (width <= 22.5em) {
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	/* Wide: the page title one step up, as on Your night (G-34). */
	@media (width >= 64em) {
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	.form {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: var(--enc-space-lg);
	}
	.field {
		display: grid;
		gap: var(--enc-space-xs);
	}
	label,
	.ctlab {
		margin: 0;
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
	}
	/* The prototype's `.ctlab`: a sign-face label with its note beside it, wrapping under it when narrow. */
	.ctlab {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-stretch: condensed;
	}
	.colours {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	/* The same field as G-01's name: an action-tall input, its text at least 16 px, the focus edge and halo. */
	input {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--enc-size-action);
		padding-inline: var(--enc-space-base);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-semibold);
	}
	input:focus-visible {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus-halo);
		border-color: var(--enc-color-accent-focus);
	}
	.preview {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
	}
	/* Pinned over the Now bar, with a fade into the phase's background (§3 row 6). While the page scrolls, its bottom
	   inset sits under the bar, so Save meets the bar's edge (the prototype's `.go.stick`, bottom -xl). */
	.actions {
		position: sticky;
		margin-top: auto;
		bottom: calc(var(--dock-h, 0rem) - var(--enc-space-xl));
		padding: var(--enc-space-lg) 0 var(--enc-space-xl);
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg) var(--enc-space-lg));
	}
	/* Wide: the Now bar has no inset above it, so Save's own bottom inset ends at the bar's edge. */
	@media (width >= 64em) {
		.actions {
			bottom: var(--dock-h, 0rem);
		}
	}
</style>
