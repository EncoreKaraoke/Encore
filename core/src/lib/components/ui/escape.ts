import type { Attachment } from 'svelte/attachments';

const MODAL = '[role="dialog"][aria-modal="true"], [role="alertdialog"]';

/** Esc for a surface that is not a modal, such as C1b's side panel, while it is mounted. It closes it unless the key
 *  was already handled or a modal dialog is open: bits-ui's own Escape layer closes that one first (#5465). */
export function escapeCloses(close: () => void): Attachment {
	return () => {
		const onkeydown = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector(MODAL)) return;
			e.preventDefault();
			close();
		};
		window.addEventListener('keydown', onkeydown);
		return () => window.removeEventListener('keydown', onkeydown);
	};
}
