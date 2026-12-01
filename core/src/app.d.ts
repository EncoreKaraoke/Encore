declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		interface PageState {
			/** The Queue sheet is open over this page (#1475): a history entry, so Back closes it. */
			queueSheet?: boolean;
		}
		// interface Platform {}
	}
}

// `blocking="render"` (HTML's render-blocking attribute) is not in Svelte's element types yet; PageHeader uses it.
declare module 'svelte/elements' {
	interface HTMLLinkAttributes {
		blocking?: 'render' | null;
	}
}

export {};
