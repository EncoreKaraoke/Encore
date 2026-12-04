// C7 helpers shared by the chip, the bubbles and the slot picker.
import type { Slot } from '$lib/contract';
import type { PersonView } from '$lib/party/types';

export const SLOTS: readonly Slot[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** The slot's fill: `color.singer.N` (DS-06). */
export const slotColour = (slot: Slot) => `var(--enc-color-singer-${slot})`;

/** The first letter of a name, by code point so an accented or emoji start is not split. */
export const initialOf = (name: string) => ([...name.trim()][0] ?? '').toLocaleUpperCase();

export const personInitial = (p: Pick<PersonView, 'firstName' | 'name'>) => initialOf(p.firstName || p.name);
