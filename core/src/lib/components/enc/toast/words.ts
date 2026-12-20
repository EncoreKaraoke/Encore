// C9's words (#5852): KitWords' `toast`, read by EncToaster and each EncToast (sonner mounts the toasts itself, under
// the toaster, so the shell's context reaches them).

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
