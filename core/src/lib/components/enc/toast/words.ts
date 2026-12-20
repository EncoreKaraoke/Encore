// C9's words, from the caller (#5852): EncToaster takes them as a prop and hands them to each toast through context,
// since sonner mounts the toasts itself.
import { getContext, setContext } from 'svelte';

export interface ToastWords {
	undo: string;
	tryAgain: string;
	/** An Undo that failed in place. */
	couldntSave: string;
	/** The Undo is off while offline, read as its description. */
	wait: string;
	onTv: (s: string) => string;
	tooLate: (why: string) => string;
	songChanged: string;
}

const KEY = Symbol('toast-words');

/** Called by EncToaster at init. */
export function setToastWords(words: ToastWords): void {
	setContext(KEY, words);
}

/** At component init: the words of the toaster above. */
export function toastWords(): ToastWords {
	const words = getContext<ToastWords | undefined>(KEY);
	if (!words) throw new Error('EncToast needs an EncToaster above it');
	return words;
}
