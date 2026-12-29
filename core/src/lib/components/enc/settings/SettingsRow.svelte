<!-- C13 SettingsRow (02 C13, components.md §13): icon, label, helper and one control, saved on change (C-SET-01).
  Locked (C-24) replaces the control with the lock and who to ask; disabled says why in the helper. -->
<script lang="ts" module>
	export type { SettingsControl } from './settings-row';
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { tapReasonSoon } from '$lib/components/enc/disclosure/tap-offline';
	import { kitWords } from '../kit-words';
	import { roomStatus } from '../room-status';
	import Tag from '../tag/Tag.svelte';
	import InfoPop from '../disclosure/InfoPop.svelte';
	import ConfirmSheet from '../sheet/Confirm.svelte';
	import ConfirmPair from '../confirm/ConfirmPair.svelte';
	import { inCanvas } from '../canvas';
	import SettingsPicker from './SettingsPicker.svelte';
	import SettingsSegmented from './SettingsSegmented.svelte';
	import SettingsStepper from './SettingsStepper.svelte';
	import SettingsSwitch from './SettingsSwitch.svelte';
	import Alert from '../icons/Alert.svelte';
	import Back from '../icons/Back.svelte';
	import Check from '../icons/Check.svelte';
	import Lock from '../icons/Lock.svelte';
	import { saidElsewhere } from '../said-elsewhere';
	import { RowSave } from './row-save.svelte';
	import { clip, type SettingsRowProps } from './settings-row';

	let {
		label,
		helper,
		info,
		icon: Icon,
		badge,
		badgeVariant,
		leading,
		helperLine,
		foot,
		control,
		lock = null,
		onlocked,
		disabledReason: ownReason,
		disabled: off = false,
		offline = false,
		tapReason,
		describedBy,
		draft = false
	}: SettingsRowProps = $props();

	const id = $props.id();
	const room = roomStatus();
	const kit = kitWords();
	const words = kit.settingsRow;
	const tapRow = $derived(['toggle', 'radio', 'select', 'destructive', 'action'].includes(control.kind));
	/** Offline on a button row, or a tap reason on a button or link row: aria-disabled, so a tap can say why (P3). */
	const soft = $derived(
		!off &&
			!ownReason &&
			!lock &&
			((Boolean(tapReason) && (tapRow || control.kind === 'navigate')) || (offline && tapRow))
	);
	const softWhy = $derived(tapReason ?? kit.tapOffline);
	const disabledReason = $derived(ownReason ?? (offline && !tapRow ? kit.tapOffline : undefined));
	const disabled = $derived(off || Boolean(disabledReason));
	// #4897: a reason the page's banner already says stays the row's description only; the row keeps its helper.
	const elsewhere = saidElsewhere();
	const quiet = $derived(elsewhere(disabledReason));
	const shownReason = $derived(quiet ? undefined : disabledReason);
	function softTap(e: MouseEvent): void {
		e.preventDefault();
		// Loaded on the tap, as C8's: the toast stays out of every screen that only draws a row.
		tapReasonSoon(tapReason);
	}

	// C-SET-01 (RowSave): the value shows at once, then Saving…, ✓ Saved, or a rollback.
	const roomValue = $derived(
		control.kind === 'toggle' || control.kind === 'radio' ? control.checked : 'value' in control ? control.value : null
	);
	const row = new RowSave(
		() => roomValue,
		() => draft,
		// Loaded on a lock, as the tap's toast: the toast stays out of every screen that only draws a row.
		(err) =>
			void import('$lib/components/enc/toast/toast').then((m) => m.toast.fail(words.lockedToast(err, room.nameOf)))
	);
	const status = $derived(row.status);
	const save = <T,>(v: T, run: (v: T) => Promise<void>) => row.save(v, run);
	const shown = <T,>(v: T): T => row.shown(v);

	const host = $derived(lock?.by.firstName ?? '');
	const lockLine = $derived(lock?.away ? words.lockAway(host, lock.away.opensInMin) : words.locked(host));
	let sheetOpen = $state(false);
	// ENC-NGW-002: in the canvas a destructive row asks in place (ConfirmPair), not in a sheet.
	const canvas = inCanvas();
	let asker: HTMLButtonElement | undefined = $state();
	// Focus goes back to the row unless another row's new pair has it. In a sheet the trap moves it on (to ×), not to
	// the body, so where it landed is no sign the user moved it.
	const refocus = () => {
		if (!document.activeElement?.closest('[data-region="confirm-pair"]')) asker?.focus();
	};
	// S-06 §5 Locked (#4988): a lock under the open confirm or sheet closes it and opens C-24, so the lock view's swap is
	// never a silent loss, and the confirm doesn't come back when the lock lifts.
	$effect(() => {
		if (!lock || !untrack(() => sheetOpen)) return;
		sheetOpen = false;
		untrack(() => onlocked?.());
	});
	/** The value a toggle's open confirm turns it to. */
	let asked = $state(false);
	let acting = $state(false);
	const tag = $derived(control.kind === 'navigate' ? control.tag : undefined);
	const sub = $derived(shownReason || (lock ? lockLine : helper));
	// A disabled or locked row's why wins over its own helper line.
	const line = $derived(shownReason || lock ? undefined : helperLine);
	const described = $derived(
		[sub || line ? `${id}-h` : '', soft ? `${id}-o` : '', quiet ? `${id}-r` : '', describedBy ?? '']
			.filter(Boolean)
			.join(' ') || undefined
	);
	// P1's (i) is a button, so it never sits inside a row that is itself a link or a button (a locked row).
	const infoHere = $derived(Boolean(info) && !lock && control.kind !== 'navigate' && control.kind !== 'action');
</script>

{#snippet text(inButton = false, savingInHelper = false)}
	<span class="tx">
		<b id={infoHere ? undefined : `${id}-l`}>
			{#if leading}{@render leading()}{/if}{#if infoHere}<InfoPop
					label={label}
					text={info!}
					labelId="{id}-l"
				/>{:else}{label}{/if}
			{#if badge}<Tag label={badge} variant={badgeVariant} />{/if}
		</b>
		{#if status === 'error' && inButton}
			<!-- A button row can't hold a second button: tapping the row again is the retry. -->
			<small role="alert"><Alert aria-hidden="true" />{words.couldntSave}</small>
		{:else if status === 'error'}
			<small role="alert"
				><Alert aria-hidden="true" />{words.couldntSaveShort}<button
					type="button"
					class="lnk"
					onclick={() => row.retry?.()}>{words.tryAgain}</button
				></small
			>
		{:else if status === 'saved'}
			<small class="saved" role="status"><Check aria-hidden="true" />{words.saved}</small>
		{:else if status === 'saving' && savingInHelper}
			<!-- A stacked row (segmented) has no end slot beside its control, so Saving… takes the helper's place. -->
			<small class="saving" role="status"><span class="spin" aria-hidden="true"></span>{words.saving}</small>
		{:else if line}
			<small id="{id}-h">{@render line()}</small>
		{:else if sub}
			<small id="{id}-h">{sub}</small>
		{/if}
		{#if foot}{@render foot()}{/if}
	</span>
{/snippet}

{#snippet lead()}
	{#if lock}<Lock class="si" aria-hidden="true" />{:else if Icon}<Icon class="si" aria-hidden="true" />{/if}
{/snippet}

{#snippet saving()}
	<span class="end"><span class="saving"><span class="spin" aria-hidden="true"></span>{words.saving}</span></span>
{/snippet}

{#snippet endTag()}
	<!-- A locked row keeps its status (C-08's Out of sync): the lock stops the control, not the news. -->
	{#if tag}<span class="end"><Tag variant={tag.variant} icon={tag.icon} label={tag.label} /></span>{/if}
{/snippet}

{#if lock && onlocked}
	<!-- Named by everything it shows, the label and who to ask (SC 2.5.3). -->
	<button type="button" class="setr lock" onclick={() => onlocked()}>
		{@render lead()}{@render text(true)}{@render endTag()}
	</button>
{:else if lock}
	<!-- No C-24 to open: the row only reads, so it isn't a control at all. -->
	<div class="setr lock">{@render lead()}{@render text()}{@render endTag()}</div>
{:else if control.kind === 'navigate'}
	{@const c = control}
	{#snippet navEnd()}
		<span class="end" class:pending={c.pending}>
			<!-- ENC-NGSET-002's fix dot: this row needs doing ("None yet"); its value says so in words. -->
			{#if c.fix}<span class="fix" data-fix aria-hidden="true"></span>{/if}
			{#if c.value}<span class="val fit">{clip(c.value)}</span>{/if}
			{#if c.badge}<Tag label={c.badge} />{/if}
			<!-- A status tag sits at the row's end, before the chevron, as the prototype's `setrow` value. -->
			{#if tag}<Tag variant={tag.variant} icon={tag.icon} label={tag.label} />{/if}
			<Back class="chev" aria-hidden="true" />
		</span>
	{/snippet}
	{#if soft}
		<!-- A link with nowhere to go yet is the prototype's button (`why`): focusable, and a tap says why. -->
		<button
			type="button"
			class="setr"
			class:bare={!c.value && !c.badge && !tag}
			aria-disabled="true"
			aria-describedby={described}
			onclick={softTap}>{@render lead()}{@render text(true)}{@render navEnd()}</button
		>
	{:else}
		<a
			class="setr"
			class:bare={!c.value && !c.badge && !tag}
			class:lit={c.current}
			href={disabled ? undefined : c.href}
			aria-current={c.current ? 'page' : undefined}
			aria-disabled={disabled || undefined}
			aria-describedby={described}
			onclick={(e) => c.onnavigate?.(e)}
		>
			{@render lead()}{@render text()}{@render navEnd()}
		</a>
	{/if}
{:else if control.kind === 'toggle'}
	{@const c = control}
	{@const on = shown(c.checked)}
	{@const ask = asked ? c.confirmOn : c.confirmOff}
	<button
		type="button"
		class="setr"
		class:err={status === 'error'}
		role="switch"
		aria-checked={on}
		aria-labelledby="{id}-l"
		aria-busy={status === 'saving' || undefined}
		aria-describedby={described}
		aria-disabled={soft || undefined}
		disabled={disabled}
		onclick={soft
			? softTap
			: () => {
					// A switch with a confirm ignores taps while its save is on the way, so a double tap on Keep never opens
					// Forget (G-31 §11, #4973); a plain one keeps its latest-wins burst.
					if ((c.confirmOff || c.confirmOn) && status === 'saving') return;
					if (!(on ? c.confirmOff : c.confirmOn)) return save(!on, c.onchange);
					asked = !on;
					sheetOpen = true;
				}}
	>
		{@render lead()}{@render text(true)}
		{#if status === 'saving'}{@render saving()}{:else}
			<span class="end"><SettingsSwitch on={on} off={disabled} /></span>
		{/if}
	</button>
	{#if ask}
		<ConfirmSheet
			{...ask}
			open={sheetOpen}
			oncancel={() => (sheetOpen = false)}
			onconfirm={async () => {
				// Turning on waits on the server with the sheet open (ADM-SH-20); a refusal throws and the switch stays off.
				if (asked) await c.onchange(true);
				sheetOpen = false;
				if (!asked) save(false, c.onchange);
			}}
		/>
	{/if}
{:else if control.kind === 'stepper'}
	{@const c = control}
	<div class="setr" class:err={status === 'error'} aria-busy={status === 'saving' || undefined}>
		{@render lead()}{@render text()}
		<span class="end mstep" role="group" aria-labelledby="{id}-l" aria-describedby={described}>
			<SettingsStepper
				control={c}
				value={shown(c.value)}
				id={id}
				label={label}
				disabled={disabled}
				onstep={(n) => save(n, c.onchange)}
			/>
		</span>
	</div>
{:else if control.kind === 'segmented'}
	{@const c = control}
	<div class="setr stack" class:err={status === 'error'} aria-busy={status === 'saving' || undefined}>
		{@render lead()}{@render text(false, true)}
		<SettingsSegmented
			control={c}
			value={shown(c.value)}
			labelledby="{id}-l"
			disabled={disabled}
			onpick={(next) => save(next, c.onchange)}
		/>
	</div>
{:else if control.kind === 'radio'}
	{@const c = control}
	{@const on = shown(c.checked)}
	<button
		type="button"
		class="setr opt"
		class:err={status === 'error'}
		role="radio"
		aria-checked={on}
		aria-labelledby="{id}-l"
		tabindex={on ? 0 : -1}
		aria-describedby={described}
		aria-disabled={soft || c.only || undefined}
		disabled={disabled}
		onclick={soft ? softTap : () => !on && !c.only && save(true, () => c.onchange())}
	>
		{@render lead()}{@render text(true)}
		<Check class="tick" aria-hidden="true" />
	</button>
{:else if control.kind === 'select'}
	{@const c = control}
	{@const v = shown(c.value)}
	<!-- C-SET-02: the current value and a chevron; the picker is a sheet of tick rows. -->
	<button
		type="button"
		class="setr"
		class:err={status === 'error'}
		aria-haspopup="dialog"
		aria-busy={status === 'saving' || undefined}
		aria-describedby={described}
		aria-disabled={soft || undefined}
		disabled={disabled}
		onclick={soft ? softTap : () => (sheetOpen = true)}
	>
		{@render lead()}{@render text(true)}
		{#if status === 'saving'}{@render saving()}{:else}
			<span class="end">
				<span class="val fit">{clip(c.options.find((o) => o.value === v)?.label ?? v)}</span>
				<Back class="chev" aria-hidden="true" />
			</span>
		{/if}
	</button>
	<SettingsPicker
		control={c}
		value={v}
		open={sheetOpen}
		onclose={() => (sheetOpen = false)}
		onpick={(value) => save(value, c.onchange)}
	/>
{:else if control.kind === 'destructive'}
	{@const c = control.confirm}
	{#if canvas && sheetOpen}
		<!-- ENC-NGW-002: on the canvas the row asks in place, and Cancel puts it back. -->
		<ConfirmPair
			question={c.title}
			confirmLabel={c.confirmLabel}
			danger={c.danger ?? true}
			offline={c.offline}
			onlocked={c.onlocked}
			oncancel={() => void ((sheetOpen = false), tick().then(refocus))}
			onconfirm={async () => {
				await c.onconfirm();
				sheetOpen = false;
			}}
		/>
	{:else}
		<!-- C-SET-06: always asks first; red only when the confirm itself is a danger. -->
		<button
			type="button"
			class="setr"
			class:danger={c.danger && !control.plain}
			aria-haspopup={canvas ? undefined : 'dialog'}
			data-ask
			aria-describedby={described}
			aria-disabled={soft || undefined}
			disabled={disabled}
			bind:this={asker}
			onclick={soft ? softTap : () => (sheetOpen = true)}
		>
			{@render lead()}{@render text(true)}
			{#if !c.danger}<span class="end"><Back class="chev" aria-hidden="true" /></span>{/if}
		</button>
	{/if}
	{#if !canvas}
		<ConfirmSheet
			{...c}
			open={sheetOpen}
			oncancel={() => (sheetOpen = false)}
			onconfirm={async () => {
				await c.onconfirm();
				sheetOpen = false;
			}}
		/>
	{/if}
{:else if control.kind === 'action'}
	{@const c = control}
	<!-- Not optimistic (ADM-SH-20): busy until the server answers. -->
	<button
		type="button"
		class="setr"
		aria-busy={acting || undefined}
		aria-describedby={described}
		aria-disabled={soft || undefined}
		disabled={disabled || acting}
		onclick={soft
			? softTap
			: async () => {
					acting = true;
					try {
						await c.onselect();
					} finally {
						acting = false;
					}
				}}
	>
		{@render lead()}{@render text(true)}
		{#if acting}{@render saving()}{:else if c.chevron}<span class="end"><Back class="chev" aria-hidden="true" /></span
			>{/if}
	</button>
{:else}
	<div class="setr">
		{@render lead()}{@render text()}
		<!-- No value, no end: an empty one would wrap to a line of its own under a full-width label. An info value is
		  read out (G-36's version, to support), so it shows whole and wraps, never cut at 20 (#5193). -->
		{#if control.value}<span class="end"><span class="val">{control.value}</span></span>{/if}
	</div>
{/if}
<!-- P3's reason stays the row's description while the tap is what shows it, as C8's. -->
{#if soft}<span id="{id}-o" hidden>{softWhy}</span>{/if}
{#if quiet}<span id="{id}-r" hidden>{disabledReason}</span>{/if}

<style>
	.setr {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs) var(--enc-space-md);
		width: 100%;
		min-width: 0;
		min-height: var(--enc-size-row);
		margin: 0;
		padding: var(--enc-space-xs) var(--enc-space-base);
		border: 0;
		border-radius: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		text-decoration: none;
		transition: background-color var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	/* A switch stays at its row's end at any width, the label and helper wrapping beside it (G-31 §3), so at 320 a
	   page's first switches stay clear of the Now bar (#2705). */
	.setr[role='switch'] {
		flex-wrap: nowrap;
	}
	/* So does a link's lone chevron, as the prototype's does: at 320 A-06's At a glance rows kept wrapping it
	   to a line of its own. */
	.setr.bare {
		flex-wrap: nowrap;
	}
	:is(button, a).setr:not(:disabled, [aria-disabled='true']) {
		cursor: pointer;
	}
	:is(button, a).setr:not(:disabled, [aria-disabled='true']):hover {
		background: var(--enc-color-surface-raised);
	}
	:is(button, a).setr:not(:disabled, [aria-disabled='true']):active {
		background: var(--enc-color-surface-pressed);
	}
	.setr:focus-visible {
		outline-offset: calc(var(--enc-border-tube-pressed) * -1);
		border-radius: var(--enc-radius-md);
	}
	.setr > :global(.si) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-text-secondary);
	}
	/* DL-BLD-73 (#3733): the label takes its own width, so a value stays beside it whenever both fit, and drops under it
	   only when they don't (the prototype's fixed basis dropped "Song colours" beside a short label). */
	.tx {
		flex: 1 1 auto;
		min-width: 0;
		display: grid;
		gap: var(--enc-space-3xs);
	}
	/* A label longer than its line wraps beside its icon (the only thing before it), never under it: only the value
	   drops. */
	.tx:not(:first-child) {
		max-width: calc(100% - var(--enc-size-icon) - var(--enc-space-md));
	}
	.tx > b {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-weight: var(--enc-font-weight-semibold);
	}
	/* The prototype's label and (i) are both items of this flex line, so its gap comes before the (i)'s own margin. */
	.tx > b > :global(.dp-lab) {
		gap: var(--enc-space-2xs);
	}
	/* A helper wraps to the label's width and never widens it, so only the label decides whether the value fits. */
	.tx > small {
		contain: inline-size;
		font-size: var(--enc-font-size-phone-small);
		line-height: var(--enc-font-line-height-hint);
		color: var(--enc-color-text-secondary);
	}
	.end {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: none;
		max-width: 100%;
		margin-left: auto;
		color: var(--enc-color-text-secondary);
	}
	.val {
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	/* A value still being read: unpainted, its end isn't a layout shift when the value lands beside the open page. */
	.end.pending {
		visibility: hidden;
	}
	/* settings.md §3: the fix dot, status.warn.fg, the prototype's `.fix` size. */
	.fix {
		flex: none;
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		border-radius: 50%;
		background: var(--enc-color-status-warn-fg);
	}
	/* C-SET-04 (#4450): a link or picker row's value shows whole, cut with "…" only past 20 characters (`clip`), never
	   clipped by its box (#4081's ellipsis left "Behind the lyrics" at 320 with no value at all). It stays beside the
	   label whenever both fit, and drops under it, at the row's end, when they don't (DL-BLD-73). The label and its
	   value sit xs apart, not md, so at 390 "Sound and output" keeps "TV speakers" beside it (#4293): the row's gap is
	   xs and the icon keeps its md with a margin. */
	.setr:has(> .end > .fit) {
		column-gap: var(--enc-space-xs);
	}
	.setr:has(> .end > .fit) > :global(.si) {
		margin-inline-end: calc(var(--enc-space-md) - var(--enc-space-xs));
	}
	/* A value wraps only at its spaces, and only when it alone is wider than the row (DL-BLD-79). */
	.fit {
		overflow-wrap: break-word;
		text-align: end;
	}
	/* An end that is only a chevron never drops to a line of its own: the label wraps beside it, as the prototype's
	   (A-16's bulk row, A-12's Delete at 320). */
	.setr:has(> .end > :global(.chev:only-child)) {
		flex-wrap: nowrap;
	}
	.end :global(.chev) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: scaleX(-1);
	}
	/* ENC-NGSET-013 (style guide §15): the row open beside the list is lit, and its chevron goes (it's already open). */
	a.setr.lit {
		background: var(--enc-color-surface-raised);
		border-radius: var(--enc-radius-row);
		box-shadow: inset var(--enc-border-tube-lit) 0 0 var(--enc-color-accent-primary);
	}
	a.setr.lit .end :global(.chev) {
		opacity: 0;
	}
	/* The toggle's switch, the stepper and the segmented bar draw themselves (SettingsSwitch, -Stepper, -Segmented). */

	/* Radio: one option of a choice; the checked one shows the tick. */
	.setr > :global(.tick) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		margin-left: auto;
		color: var(--enc-color-accent-add);
		opacity: 0;
	}
	.setr[aria-checked='true'] > :global(.tick) {
		opacity: 1;
	}
	.opt[aria-checked='true'] .tx > b {
		font-weight: var(--enc-font-weight-black);
	}

	/* States */
	.setr:disabled,
	.setr[aria-disabled='true'] {
		cursor: not-allowed;
	}
	.setr:disabled .tx > b,
	.setr[aria-disabled='true'] .tx > b {
		color: var(--enc-color-text-secondary);
	}
	.saving,
	.saved {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
	.saving {
		color: var(--enc-color-text-secondary);
	}
	.saved {
		color: var(--enc-color-status-ok-fg);
	}
	.saved :global(svg),
	.err small :global(svg) {
		flex: none;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.spin {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		border-radius: 50%;
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-top-color: var(--enc-color-accent-add);
		animation: spin var(--enc-motion-duration-spin) linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
	.err {
		background: var(--enc-color-status-error-plate);
		box-shadow: inset 0 0 0 var(--enc-border-line) var(--enc-color-status-error-fg);
	}
	.err .tx > small {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		color: var(--enc-color-status-error-text);
	}
	.lnk {
		min-height: var(--enc-size-tap-min);
		margin: calc(var(--enc-space-sm) * -1) 0;
		padding: 0 var(--enc-space-xs);
		border: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-bold);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	.danger > :global(.si) {
		color: var(--enc-color-status-error-fg);
	}
	.danger .tx > b {
		color: var(--enc-color-status-error-text);
	}
	.lock > :global(.si) {
		color: var(--enc-color-accent-cheer);
	}
</style>
