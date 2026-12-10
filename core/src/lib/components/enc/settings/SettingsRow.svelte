<!-- C13 SettingsRow (02 C13, components.md §13): icon, label, helper and one control, saved on change (C-SET-01).
  Locked (C-24) replaces the control with the lock and who to ask; disabled says why in the helper. -->
<script lang="ts" module>
	import type { Component, ComponentProps } from 'svelte';
	import type { ApiError } from '$lib/contract';
	import type { TagVariant } from '../tag/Tag.svelte';
	import type Confirm from '../sheet/Confirm.svelte';

	type Save<T> = (v: T) => Promise<void>;
	export type SettingsControl =
		| {
				kind: 'navigate';
				href: string;
				value?: string;
				badge?: string;
				tag?: { variant: Exclude<TagVariant, 'host'>; icon?: Component; label: string };
				onnavigate?: (e: MouseEvent) => void;
		  }
		| {
				kind: 'toggle';
				checked: boolean;
				onchange: Save<boolean>;
				/** Asks first before turning off (G-31's Keep, which can't be undone); the switch stays on until yes. */
				confirmOff?: Omit<ComponentProps<typeof Confirm>, 'open' | 'oncancel' | 'onconfirm'>;
				/** Asks first before turning on (A-18/A-20's admin power, R4B-01); the switch moves once the server has said
				 *  yes (ADM-SH-20), and a refusal leaves it off. */
				confirmOn?: Omit<ComponentProps<typeof Confirm>, 'open' | 'oncancel' | 'onconfirm'>;
		  }
		| {
				kind: 'stepper';
				value: number;
				min: number;
				max: number;
				step?: number;
				/** Values strictly between the two are skipped (A-16's phones: 0 is no limit, then 4–40). */
				gap?: [number, number];
				format?: (n: number) => string;
				sub?: string;
				decLabel?: string;
				incLabel?: string;
				/** Why − or + is off at its end (C-BTN-02, C-04's "Earliest" / "Latest"): the button stays focusable and
				 *  reads it as its description. Without one, the end button is plainly disabled. */
				minReason?: string;
				maxReason?: string;
				onchange: Save<number>;
		  }
		| { kind: 'segmented'; value: string; options: { value: string; label: string }[]; onchange: Save<string> }
		| {
				kind: 'select';
				value: string;
				/** `disabled`: listed but not pickable, its `hint` saying why (A-08's "Not on this worker"). */
				options: { value: string; label: string; hint?: string; disabled?: boolean }[];
				title: string;
				onchange: Save<string>;
				/** A footer button in the sheet (A-08's "Reset to the default"), shown only when given. */
				reset?: { label: string; onreset: () => void };
		  }
		| {
				kind: 'radio';
				checked: boolean;
				group: string;
				onchange: () => Promise<void>;
				/** The only option there is (A-15's audio source): shown chosen, announced as not operable. */
				only?: boolean;
		  }
		| {
				kind: 'destructive';
				confirm: Omit<ComponentProps<typeof Confirm>, 'open' | 'oncancel'>;
				/** A danger confirm behind a plain row (A-18's Sign out phones and Reset password). */
				plain?: boolean;
		  }
		/** A row that does one thing at once, with no confirm, because it only affects you (A-20's Sign out). */
		| { kind: 'action'; onselect: () => Promise<void> }
		| { kind: 'info'; value: string };

	/** A save's refusal was the host's lock (`403 locked`). */
	const isLocked = (e: unknown): e is ApiError =>
		typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'locked';

	/** C-SET-04: a value past 20 characters ends in "…"; the full value is on the next page. */
	const clip = (v: string) => ([...v].length > 20 ? `${[...v].slice(0, 20).join('')}…` : v);
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import type { LockView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import { errorCopy } from '$lib/copy/errors';
	import { SEP } from '$lib/copy/sep';
	import { party } from '$lib/party/store.svelte';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { Button } from '$lib/components/ui/button';
	import Tag from '../tag/Tag.svelte';
	import InfoPop from '../disclosure/InfoPop.svelte';
	import ConfirmSheet from '../sheet/Confirm.svelte';
	import ResponsiveSheet from '../sheet/ResponsiveSheet.svelte';
	import SettingsGroup from './SettingsGroup.svelte';
	import Self from './SettingsRow.svelte';
	import Alert from '../icons/Alert.svelte';
	import Back from '../icons/Back.svelte';
	import Check from '../icons/Check.svelte';
	import Lock from '../icons/Lock.svelte';
	import Minus from '../icons/Minus.svelte';
	import Plus from '../icons/Plus.svelte';
	import { SaveHold } from '../save-hold.svelte';
	import { saidElsewhere } from '../said-elsewhere';

	interface Props {
		label: string;
		helper?: string;
		/** Lean P1: an (i) after the label that opens this one sentence under it, in the helper's place. */
		info?: string;
		icon?: Component;
		badge?: string;
		/** The badge's Tag variant (A-08's `warn` "Slow on CPU"); neutral by default. */
		badgeVariant?: TagVariant;
		/** Drawn before the label (C-10's SingerChip); `label` stays the row's name. */
		leading?: Snippet;
		/** Drawn as the helper line, in its place (A-06's At a glance status: "⚠ 1 of 3 online"). */
		helperLine?: Snippet;
		/** Drawn under the helper, in the row's words, so the end centres on both (A-08's "Default" line). */
		foot?: Snippet;
		control: SettingsControl;
		/** C-24; `null` = not locked. */
		lock?: LockView | null;
		/** Opens C-24 when a locked row is tapped. */
		onlocked?: () => void;
		/** C-BTN-02: shown as the helper while the control is disabled. */
		disabledReason?: string;
		/** Disabled with its helper kept, for a page that says why elsewhere (H-05's pending invite). */
		disabled?: boolean;
		/** Dimmed because the phone is offline (lean P3, as C8's `offline`): a button row stays focusable with its own
		 *  helper, and a tap says "Reconnecting… try again in a moment". A `disabledReason` of its own wins. A link,
		 *  stepper or segmented row has no tap of its own to answer, so it shows that reason as its helper. */
		offline?: boolean;
		/** Dimmed with its helper kept, saying why only on a tap (lean P3, G-31's password row until kept): a button or
		 *  link row stays focusable, reads this as its description, and a tap toasts it and opens nothing. */
		tapReason?: string;
		/** The id of what says why elsewhere on the page (H-05's pending invite), read with the row's own helper. */
		describedBy?: string;
		/** The control edits a draft its page saves in one go (A-12): no Saving… or Saved on the row. */
		draft?: boolean;
	}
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
	}: Props = $props();

	const id = $props.id();
	const tapRow = $derived(['toggle', 'radio', 'select', 'destructive', 'action'].includes(control.kind));
	/** Offline on a button row, or a tap reason on a button or link row: aria-disabled, so a tap can say why (P3). */
	const soft = $derived(
		!off &&
			!ownReason &&
			!lock &&
			((Boolean(tapReason) && (tapRow || control.kind === 'navigate')) || (offline && tapRow))
	);
	const softWhy = $derived(tapReason ?? t.state.conn.tapToast);
	const disabledReason = $derived(ownReason ?? (offline && !tapRow ? t.state.conn.tapToast : undefined));
	const disabled = $derived(off || Boolean(disabledReason));
	// #4897: a reason the page's banner already says stays the row's description only; the row keeps its helper.
	const elsewhere = saidElsewhere();
	const quiet = $derived(elsewhere(disabledReason));
	const shownReason = $derived(quiet ? undefined : disabledReason);
	function softTap(e: MouseEvent): void {
		e.preventDefault();
		const now = Date.now();
		// Loaded on the tap, as C8's: the toast stays out of every screen that only draws a row.
		void import('$lib/components/enc/disclosure/reason').then((r) =>
			tapReason ? r.tapReason(tapReason, undefined, now) : r.tapOffline(now)
		);
	}

	// C-SET-01: the value shows at once, the control shows Saving…, then ✓ Saved for 2 s; a failure rolls it back.
	// The saved value stays shown until the room's own value catches up (SaveHold).
	const roomValue = $derived(
		control.kind === 'toggle' || control.kind === 'radio' ? control.checked : 'value' in control ? control.value : null
	);
	const hold = new SaveHold<unknown>(() => roomValue);
	let status = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let retry: (() => void) | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	// Only the latest save settles the row, so an earlier one landing mid-burst never flashes its older value.
	let latest = 0;
	function save<T>(v: T, run: (v: T) => Promise<void>) {
		if (draft) return void run(v);
		clearTimeout(timer);
		const mine = ++latest;
		hold.begin(v);
		status = 'saving';
		retry = () => save(v, run);
		const settle = (ok: boolean, err?: unknown) => {
			if (mine !== latest) return;
			hold.settle(ok);
			// A lock that landed mid-save: the row rolls back and the toast names the host, not Couldn't save (#5127).
			if (!ok && isLocked(err)) {
				status = 'idle';
				const nameOf = (pid: string) => party.people.get(pid)?.firstName;
				void import('$lib/components/enc/toast/toast').then((m) => m.toast.fail(errorCopy(err, nameOf)));
				return;
			}
			status = ok ? 'saved' : 'error';
			if (ok) timer = setTimeout(() => (status = 'idle'), 2000);
		};
		run(v).then(
			() => settle(true),
			(e: unknown) => settle(false, e)
		);
	}
	$effect(() => () => clearTimeout(timer));
	// `v` is the control's own value, which is `roomValue`; the hold's value wins while there is one.
	const shown = <T,>(v: T): T => (hold.value === roomValue ? v : (hold.value as T));

	const host = $derived(lock?.by.firstName ?? '');
	const lockLine = $derived(
		lock?.away
			? t.settings.lockAway(host, lock.away.opensInMin)
			: `${t.host.locked.plateLead(host)}${SEP}${t.host.ask(host)}`
	);
	let sheetOpen = $state(false);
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
			<small role="alert"><Alert aria-hidden="true" />{t.state.couldntSave}</small>
		{:else if status === 'error'}
			<small role="alert"
				><Alert aria-hidden="true" />{t.state.couldntSaveShort}<button
					type="button"
					class="lnk"
					onclick={() => retry?.()}>{t.state.tryAgain}</button
				></small
			>
		{:else if status === 'saved'}
			<small class="saved" role="status"><Check aria-hidden="true" />{t.state.saved}</small>
		{:else if status === 'saving' && savingInHelper}
			<!-- A stacked row (segmented) has no end slot beside its control, so Saving… takes the helper's place. -->
			<small class="saving" role="status"><span class="spin" aria-hidden="true"></span>{t.state.saving}</small>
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
	<span class="end"><span class="saving"><span class="spin" aria-hidden="true"></span>{t.state.saving}</span></span>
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
		<span class="end">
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
			href={disabled ? undefined : c.href}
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
			<span class="end"><span class="tgl"><i><Check aria-hidden="true" /></i></span></span>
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
	{@const v = shown(c.value)}
	{@const step = c.step ?? 1}
	{@const inGap = (n: number) => !!c.gap && n > c.gap[0] && n < c.gap[1]}
	{@const down = inGap(v - step) ? c.gap![0] : v - step}
	{@const up = inGap(v + step) ? c.gap![1] : v + step}
	{@const atMin = down < c.min}
	{@const atMax = up > c.max}
	{@const minWhy = atMin && !disabled ? c.minReason : undefined}
	{@const maxWhy = atMax && !disabled ? c.maxReason : undefined}
	<div class="setr" class:err={status === 'error'} aria-busy={status === 'saving' || undefined}>
		{@render lead()}{@render text()}
		<span class="end mstep" role="group" aria-labelledby="{id}-l" aria-describedby={described}>
			<button
				type="button"
				aria-label={c.decLabel ?? t.settings.less(label)}
				disabled={disabled || (atMin && !minWhy)}
				aria-disabled={minWhy ? 'true' : undefined}
				aria-describedby={minWhy ? `${id}-min` : undefined}
				onclick={() => !atMin && save(down, c.onchange)}><Minus aria-hidden="true" /></button
			>
			{#if minWhy}<span id="{id}-min" class="vh">{minWhy}</span>{/if}
			<span class="out">
				<output aria-live="polite">{c.format ? c.format(v) : v}</output>
				{#if c.sub}<small>{c.sub}</small>{/if}
			</span>
			<button
				type="button"
				aria-label={c.incLabel ?? t.settings.more(label)}
				disabled={disabled || (atMax && !maxWhy)}
				aria-disabled={maxWhy ? 'true' : undefined}
				aria-describedby={maxWhy ? `${id}-max` : undefined}
				onclick={() => !atMax && save(up, c.onchange)}><Plus aria-hidden="true" /></button
			>
			{#if maxWhy}<span id="{id}-max" class="vh">{maxWhy}</span>{/if}
		</span>
	</div>
{:else if control.kind === 'segmented'}
	{@const c = control}
	{@const v = shown(c.value)}
	<div class="setr stack" class:err={status === 'error'} aria-busy={status === 'saving' || undefined}>
		{@render lead()}{@render text(false, true)}
		<span class="end">
			<ToggleGroup.Root
				type="single"
				class="seg"
				disabled={disabled}
				bind:value={
					() => v,
					(next: string) => {
						if (next && next !== v) save(next, c.onchange);
					}
				}
				aria-labelledby="{id}-l"
			>
				{#each c.options as o (o.value)}
					<ToggleGroup.Item value={o.value}>
						{#if o.value === v}<Check aria-hidden="true" />{/if}{o.label}
					</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
		</span>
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
	<ResponsiveSheet open={sheetOpen} title={c.title} onclose={() => (sheetOpen = false)}>
		<SettingsGroup radiogroup={c.title}>
			{#each c.options as o (o.value)}
				<Self
					label={o.label}
					helper={o.disabled ? undefined : o.hint}
					disabledReason={o.disabled ? o.hint : undefined}
					control={{
						kind: 'radio',
						checked: o.value === v,
						group: c.title,
						onchange: async () => {
							sheetOpen = false;
							save(o.value, c.onchange);
						}
					}}
				/>
			{/each}
		</SettingsGroup>
		{#snippet footer()}
			{#if c.reset}
				{@const r = c.reset}
				<Button
					variant="quiet"
					block
					onclick={() => {
						sheetOpen = false;
						r.onreset();
					}}>{r.label}</Button
				>
			{/if}
		{/snippet}
	</ResponsiveSheet>
{:else if control.kind === 'destructive'}
	{@const c = control.confirm}
	<!-- C-SET-06: always asks first; red only when the confirm itself is a danger. -->
	<button
		type="button"
		class="setr"
		class:danger={c.danger && !control.plain}
		aria-haspopup="dialog"
		aria-describedby={described}
		aria-disabled={soft || undefined}
		disabled={disabled}
		onclick={soft ? softTap : () => (sheetOpen = true)}
	>
		{@render lead()}{@render text(true)}
		{#if !c.danger}<span class="end"><Back class="chev" aria-hidden="true" /></span>{/if}
	</button>
	<ConfirmSheet
		{...c}
		open={sheetOpen}
		oncancel={() => (sheetOpen = false)}
		onconfirm={async () => {
			await c.onconfirm();
			sheetOpen = false;
		}}
	/>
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
		{#if acting}{@render saving()}{/if}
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
	/* A switch stays at its row's end at any width or text size, the label and helper wrapping beside it (G-31 §3), so
	   at 320 × 130 % a page's first switches stay clear of the Now bar (#2705). */
	.setr[role='switch'] {
		flex-wrap: nowrap;
	}
	/* So does a link's lone chevron, as the prototype's does: at 320 × 130 % A-06's At a glance rows kept wrapping it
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
		line-height: 1.35;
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
	.stack .end {
		flex: 1 1 100%;
		margin-left: 0;
	}

	/* Toggle: the whole row is the switch; on, the thumb moves, the track fills cyan and a tick shows. */
	.tgl {
		position: relative;
		flex: none;
		width: var(--enc-size-art-row);
		height: calc(var(--enc-size-avatar) + var(--enc-space-3xs));
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-bezel);
		transition:
			background-color var(--enc-motion-duration-ui) var(--enc-motion-easing-out),
			box-shadow var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.tgl i {
		position: absolute;
		top: 50%;
		left: var(--enc-space-3xs);
		display: grid;
		place-items: center;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: 50%;
		background: var(--enc-color-text-secondary);
		color: var(--enc-color-accent-add);
		transform: translateY(-50%);
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.tgl i :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		opacity: 0;
	}
	/* On, the track glows its own cyan (the style guide's and both prototypes' `.tgl`). */
	[aria-checked='true'] > .end .tgl {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-accent-add);
		--enc-glow-color: var(--enc-color-accent-add);
		box-shadow: var(--enc-glow-sm);
	}
	[aria-checked='true'] > .end .tgl i {
		background: var(--enc-color-text-on-neon);
		transform: translate(
			calc(var(--enc-size-art-row) - var(--enc-size-icon) - var(--enc-space-3xs) * 2 - var(--enc-border-line) * 2),
			-50%
		);
	}
	[aria-checked='true'] > .end .tgl i :global(svg) {
		opacity: 1;
	}
	.setr:disabled .tgl {
		border-style: dashed;
		background: transparent;
	}
	.setr:disabled .tgl i {
		background: var(--enc-color-text-dim);
	}

	/* Stepper: − value +, spaced as any end (the prototype's `.setr .end` gap outranks its `.mstep` one). */
	/* `flex: none`: a narrow row (320 at 130 %) squeezes the value's line, never the 44 px tap (#5127). */
	.mstep button {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-tap-min);
		height: var(--enc-size-tap-min);
		padding: 0;
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.mstep button :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.mstep button:disabled,
	.mstep button[aria-disabled='true'] {
		border-style: dashed;
		background: transparent;
		color: var(--enc-color-text-dim);
		cursor: not-allowed;
	}
	.out {
		display: grid;
		justify-items: center;
		min-width: var(--enc-size-tap);
		text-align: center;
	}
	.out small {
		font-size: var(--enc-font-size-phone-min);
	}
	output {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-title);
		font-stretch: condensed;
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-primary);
	}

	/* Segmented: one bar under the label; pressed is late-night pink with a tick. */
	.end :global(.seg) {
		display: flex;
		flex-wrap: wrap;
		width: 100%;
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-3xs);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-base);
	}
	.end :global(.seg [data-slot='toggle-group-item']) {
		/* Each option takes its label's width plus a share of the rest, as the prototype's do; one never shrinks below
		   its label (a long one wraps the bar, t130) or below a tap (C-02-AT-02). A label wider than the whole bar (C-04's
		   "One before, two after" at 320 × 200 %) wraps between its words inside the bar, not off the screen. */
		flex: 1 0 auto;
		min-width: var(--enc-size-tap);
		max-width: 100%;
		white-space: normal;
		overflow-wrap: break-word;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-2xs);
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
		font-stretch: condensed;
		gap: var(--enc-space-3xs);
	}
	.end :global(.seg [data-slot='toggle-group-item'][data-state='on']) {
		--enc-glow-color: var(--enc-color-accent-late);
		background: var(--enc-color-accent-late);
		color: var(--enc-color-text-on-neon);
		box-shadow: var(--enc-glow-press);
	}
	/* Disabled (locked, offline), the pressed one is dashed as the toggle and stepper are, not faded: pink at half
	   opacity under dark text fell under 3 : 1 (C-24-AT-02). The outline keeps its size. */
	.end :global(.seg [data-slot='toggle-group-item'][data-state='on']:disabled) {
		opacity: 1;
		background: transparent;
		box-shadow: none;
		color: var(--enc-color-text-secondary);
		outline: var(--enc-border-line) dashed var(--enc-color-border-strong);
		outline-offset: calc(-1 * var(--enc-border-line));
	}
	.end :global(.seg [data-slot='toggle-group-item']:focus-visible) {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
		outline-offset: var(--enc-border-focus-offset);
	}
	.end :global(.seg svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}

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
		animation: spin 0.8s linear infinite;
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
