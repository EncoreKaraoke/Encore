// C13 SettingsRow's props, control shapes and two small helpers (#5852), kept out of the component so it stays one row.
import type { Component, ComponentProps, Snippet } from 'svelte';
import type { ApiError } from '$lib/contract';
import type { LockView } from '$lib/party/types';
import type { TagVariant } from '../tag/Tag.svelte';
import type Confirm from '../sheet/Confirm.svelte';

type Save<T> = (v: T) => Promise<void>;
export type StepperControl = {
	kind: 'stepper';
	value: number;
	min: number;
	max: number;
	step?: number;
	/** Values strictly between the two are skipped (A-16's phones: 0 is no limit, then 4–40). */
	gap?: [number, number];
	format?: (n: number) => string;
	/** ENC-NGSET-002: one step past `max` is "No limit", saved as `value` (outside min..max, e.g. 0). */
	unlimited?: { value: number; label: string };
	sub?: string;
	decLabel?: string;
	incLabel?: string;
	/** Why − or + is off at its end (C-BTN-02, C-04's "Earliest" / "Latest"): the button stays focusable and
	 *  reads it as its description. Without one, the end button is plainly disabled. */
	minReason?: string;
	maxReason?: string;
	onchange: Save<number>;
};
export type SegmentedControl = {
	kind: 'segmented';
	value: string;
	options: { value: string; label: string }[];
	onchange: Save<string>;
};
export type SettingsControl =
	| {
			kind: 'navigate';
			href: string;
			value?: string;
			badge?: string;
			/** ENC-NGSET-002: the fix dot before the value, until the thing is done (Ready tonight's "None yet"). */
			fix?: boolean;
			/** The value is still being read: the row's end holds its place unseen, so its arrival moves nothing (#2728). */
			pending?: boolean;
			tag?: { variant: Exclude<TagVariant, 'host'>; icon?: Component; label: string };
			onnavigate?: (e: MouseEvent) => void;
			/** ENC-NGSET-013: the row whose page is open beside the list (SettingsSplit): lit, `aria-current="page"`. */
			current?: boolean;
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
	| StepperControl
	| SegmentedControl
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
	| {
			kind: 'action';
			onselect: () => Promise<void>;
			/** Ends in a chevron, as the tap moves on (ENC-NGSR-004's Who with: the row sends and the page says so). */
			chevron?: boolean;
	  }
	| { kind: 'info'; value: string };

export interface SettingsRowProps {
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

/** A save's refusal was the host's lock (`403 locked`). */
export const isLocked = (e: unknown): e is ApiError =>
	typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'locked';

/** C-SET-04: a value past 20 characters ends in "…"; the full value is on the next page. */
export const clip = (v: string) => ([...v].length > 20 ? `${[...v].slice(0, 20).join('')}…` : v);
