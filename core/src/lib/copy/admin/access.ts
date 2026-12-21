// The Access screens' words: A-20 Admin access, A-05 Where's my admin key and A-04 Sign-in. en-admin.ts puts them
// under `t.admin`; admin code imports `t` from there (AR-37a).

// A-20 §8.
export const access = {
	title: 'Admin access',
	browser: {
		title: 'This browser',
		signedIn: 'Signed in on this browser',
		until: (d: string) => `Until ${d}`,
		signOut: 'Sign out',
		viaLogin: (n: string) => `Signed in with ${n}'s login`,
		stopLogin: 'Stop my login opening Admin here',
		stopLoginHelp: 'Log out on You, or turn off Use my login below.'
	},
	useLogin: { label: 'Use my login instead of the key' },
	all: {
		title: 'Every admin phone and laptop',
		open: (n: number) => (n === 1 ? '1 admin session open' : `${n} admin sessions open`),
		everywhere: 'Sign out everywhere',
		everywhereHelp: 'Including this one'
	},
	key: {
		title: 'The key',
		link: 'Admin link',
		show: 'Show',
		hide: 'Hide',
		copy: 'Copy',
		copied: 'Copied',
		fixed: 'Fixed key (ENCORE_ADMIN_TOKEN): no link to show',
		newKey: 'Make a new admin key',
		newKeyFixed: 'Change ENCORE_ADMIN_TOKEN and restart to get a new key.',
		keyOnly: 'Sign in with the admin key to see or change it.'
	},
	help: { title: 'Help', row: "Where's my admin key?" },
	everywhere: {
		title: 'Sign out everywhere?',
		// The count is null until it arrives; 1 is this session alone. The device is named at any count (#5202).
		body: (n: number | null, device: 'phone' | 'laptop') =>
			`${
				n === null
					? 'Every admin session ends.'
					: n === 1
						? '1 admin session is open, this one.'
						: `All ${n} admin sessions end.`
			} Signs out this ${device} too.`,
		bodyLogin: 'Your login is signed out on every phone and laptop, including this one. Admin key sessions stay.',
		yes: 'Sign out everywhere',
		done: 'Signed out everywhere'
	},
	newKeyConfirm: {
		title: 'Make a new admin key?',
		body: 'The old link stops working; every other admin phone is signed out.',
		yes: 'Make a new key',
		done: 'New admin key made'
	},
	signedOut: 'Signed out on this browser',
	// "· Try again" is the row's button (`accounts.retry`).
	linkFailed: "Couldn't load the link",
	failed: "Couldn't do that. Try again."
} as const;

// A-05 §8. The {code} and {b} parts are split out, so the page sets them in <code> and <b>.
export const keyHelp = {
	title: "Where's my admin key?",
	docTitle: "Where's my admin key? · Server admin · Encore",
	sub: 'Encore prints an admin link in the server log at each start.',
	s1: {
		title: '1. Read it from the log',
		line: ['In the folder with ', 'compose.yaml', ':'],
		looks: 'Example:',
		cmd: 'docker compose logs core | grep "Admin link"',
		sample: '[core] Admin link: http://192.168.1.20:3000/admin#k=ADMIN-KEY-EXAMPLE'
	},
	s2: {
		title: '2. Logs gone? Restart for a new key',
		cmd: 'docker compose restart core',
		line: ['Signed-in phones stay in. To lock them out, use ', 'Sign out everywhere', '.']
	},
	fixedNote: 'This box uses a fixed key, so a restart keeps the same one.',
	s3: {
		title: '3. Or set a fixed key',
		line: "In the core service's environment, at least 24 characters. Change it and restart to rotate.",
		cmd: 'ENCORE_ADMIN_TOKEN=<at least 24 characters>'
	},
	backSignedIn: 'Admin access',
	backSignedOut: 'Admin sign-in'
} as const;

// A-04 §8
export const signIn = {
	title: 'Server admin',
	docTitle: 'Server admin · Encore',
	keyLabel: 'Admin key',
	keyPlaceholder: 'From the server log',
	show: 'Show',
	hide: 'Hide',
	submit: 'Sign in',
	submitting: 'Signing in…',
	// Beside Sign in until the page hydrates.
	loading: 'Loading…',
	help: "Where's my admin key?",
	wrongKey: "That's not the admin key.",
	unreachable: "Couldn't reach the box · Try again",
	linkTitle: 'Signing you in…',
	linkLine: 'Checking the admin link',
	expiredTitle: 'Your session ran out',
	toastSignedIn: (date: string) => `Signed in until ${date}`,
	guest: {
		title: "This is for the box's admin",
		p1: "You don't need it to sing. Room settings are on your phone, under You.",
		note: (name: string) => `${name} runs this box.`,
		back: 'Back to the party',
		haveKey: 'I have the admin key',
		openSignedIn: 'Open Admin (signed in here)',
		// When no kept person is the admin yet (the same words as the admin snapshot's).
		someone: "The box's admin"
	}
} as const;
