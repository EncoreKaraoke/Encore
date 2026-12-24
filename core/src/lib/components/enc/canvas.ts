// ENC-NGW-002: whether a part is drawn inside the wide canvas (WideShell sets it for its centre column). By context, not
// by width: the admin and the moments are wide too, and keep their sheets.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('enc-canvas');

export const setInCanvas = (): void => void setContext(KEY, true);
export const inCanvas = (): boolean => getContext<boolean | undefined>(KEY) === true;
