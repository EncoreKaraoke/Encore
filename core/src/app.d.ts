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

export {};
