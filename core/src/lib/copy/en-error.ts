// S-02 and S-03's strings (01 §8.1), defined here once and spread into `en.state` (en.ts). Its own module so the error
// page, which SvelteKit loads on every route, imports these few lines rather than the whole phone catalogue (CLAIM 13).
export const enError = {
	backToRoom: 'Back to the room',
	error: {
		title: 'Something broke',
		// R8 allowlist: one of the two guest strings that may name the app. Second sentence only when in the line.
		body: 'Encore hit a problem on this page. Your place in the line is safe.',
		// The same without its second sentence, for a phone with no place to keep (01 §8.1).
		bodyNoPlace: 'Encore hit a problem on this page.'
	},
	notFound: {
		title: "That doesn't exist",
		body: "That night, song or link isn't here any more. It may have been deleted."
	}
} as const;
