// ENC-NGSET-015 (settings.md §1 Wide, NG-072): on the wide canvas Profile is a list and its pages open on its right.
// A pushed page shown there finds this context: it drops its own head (Back, the h1), banner and focus, which the list
// owns, and tells the list its title.
import { getContext, setContext } from 'svelte';

/** Set around the open page by the list; `title` is filled by that page. */
export interface PushSplit {
	title: string | null;
}

const KEY = Symbol('push-split');

export const setPushSplit = (split: PushSplit): void => void setContext(KEY, split);
export const pushSplit = (): PushSplit | undefined => getContext<PushSplit | undefined>(KEY);
