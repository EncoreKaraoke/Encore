import type { Component } from 'svelte';
import type { SVGAttributes } from 'svelte/elements';
import type { ButtonProps, EncButtonVariant } from '$lib/components/ui/button';

type Shared = Omit<ButtonProps, 'variant' | 'size' | 'block' | 'children' | 'ref' | 'disabled' | 'disabledReason'> & {
	label: string;
	icon?: Component<SVGAttributes<SVGSVGElement>>;
	/** For a footer whose main action is a step down (Back, Added) or whose second is outlined (Try again). */
	variant?: EncButtonVariant;
	size?: 'action' | 'tap';
};

/** One SheetActions button. C-BTN-02 as the Button lint checks it: an action that can be off names its reason,
 *  `undefined` included. */
export type SheetAction = Shared &
	({ disabled?: never; disabledReason?: string } | { disabled: boolean; disabledReason: string | undefined });
