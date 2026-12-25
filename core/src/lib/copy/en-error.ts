// S-02 and S-03's strings (01 §8.1), defined here once and spread into `en.state` (en.ts). Its own module so the error
// page, which SvelteKit loads on every route, imports these few lines rather than the whole phone catalogue (CLAIM 13).
export const enError = {
	back: 'Back',
	backToRoom: 'Back to the room',
	error: {
		// ENC-NGSH-004 (error): the shared state's words.
		title: 'Something went wrong',
		// The plain top-bar page's title under /tv and /admin, as error.html's, until their own slice.
		short: 'Something broke',
		// Lean (#3548): S-02's one sentence, shown only when in the line; a phone with no place shows the title alone.
		body: 'Your songs are safe.',
		// G-01, G-02 and G-04's failed-join plates, which keep their line until the join group's lean PR.
		bodyNoPlace: 'Encore hit a problem on this page.'
	},
	notFound: {
		// ENC-NGSH-004 (notfound).
		title: 'Nothing here',
		// The plain top-bar page's title under /tv and /admin.
		short: 'Not found',
		body: "That page doesn't exist."
	}
} as const;
