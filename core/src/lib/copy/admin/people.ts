// The People screens' words: A-17 Accounts, A-18 Account and A-19 Rooms. en-admin.ts puts them under `t.admin`;
// admin code imports `t` from there (AR-37a).
import type { RoomControl } from '$lib/contract';

// A-17 §8 Accounts.
export const accounts = {
	title: 'Accounts',
	sub: (n: number) => `${n} saved account${n === 1 ? '' : 's'}`,
	// R5-113: one line; nights kept is on the account page.
	meta: (phones: number, pw: boolean, ago: string) =>
		`${phones} phone${phones === 1 ? '' : 's'} · ${pw ? 'has a password' : 'no password'} · seen ${ago}`,
	label: { admin: 'ADMIN', host: 'HOST' },
	empty: 'No saved accounts',
	loadError: "Couldn't load this",
	retry: 'Try again',
	more: 'Show more'
} as const;

// A-18 §8 `admin.account.power.*`, the switch A-17 carries too (#2096), and its confirm (R4B-01).
export const account = {
	power: {
		needsKey: 'Needs the admin key',
		title: (n: string) => `Let ${n} open Admin without the key?`,
		body: (n: string) => `${n}'s login gets the whole box, like the admin key:`,
		// A-18 §6 / A-20 §6: what the login gets.
		grants: [
			'Workers, their jobs and models',
			'Fix, re-make and delete songs, for every room',
			'Sign phones out, reset passwords, merge and delete accounts',
			'Release a stuck host, change the join address'
		],
		signsOut: 'Their other phones are signed out.',
		// Your own login, off (A-18 §6, A-20 §6).
		stopTitle: 'Stop your login opening Admin?',
		stopBody: 'Your phones will need the admin key to open Admin.',
		stopYes: 'Stop it',
		stopped: 'Your login no longer opens Admin',
		yes: (n: string) => `Let ${n} open Admin`,
		on: (n: string) => `${n}'s login opens Admin`,
		off: (n: string) => `${n}'s login no longer opens Admin`,
		failed: "Couldn't change that. Try again.",
		// A-18's own group (§8).
		group: 'Admin power',
		row: 'Opens Admin without the key',
		hostNow: (n: string) => `${n} is tonight's host (no admin power)`
	},
	// A-18 Account (§8).
	title: 'Account',
	sub: (phones: number, pw: boolean, nights: number, ago: string) =>
		`${phones} phone${phones === 1 ? '' : 's'} · ${pw ? 'has a password' : 'no password'} · ${nights} night${nights === 1 ? '' : 's'} kept · last seen ${ago}`,
	signIn: {
		title: 'Sign-in',
		phones: (n: string) => `Sign out ${n}'s phones`,
		reset: 'Reset password'
	},
	noPassword: 'No password yet',
	// Admin power, and the server's 409 for a person with no login (D-46).
	noLogin: (n: string) => `${n} has no password to log in with`,
	noPhones: 'No phones are signed in',
	toast: {
		phonesOut: (n: string) => `${n}'s phones signed out`,
		merged: (o: string) => `Merged into ${o}`,
		deleted: (n: string) => `${n}'s account deleted`
	},
	failed: {
		phones: "Couldn't sign the phones out · Try again",
		reset: "Couldn't reset the password · Try again",
		power: "Couldn't change admin power · Try again",
		merge: "Couldn't merge · Try again",
		del: "Couldn't delete · Try again"
	},
	phonesConfirm: {
		title: (n: string) => `Sign out ${n}'s phones?`,
		body: (n: string) => `${n} keeps the account and can log in again.`,
		yes: 'Sign out phones'
	},
	resetConfirm: {
		title: (n: string) => `Reset ${n}'s password?`,
		body: 'The old password stops working.',
		yes: 'Reset password'
	},
	code: {
		title: (n: string) => `Code for ${n}`,
		line: 'Works once, for 15 minutes.',
		done: 'Done'
	},
	tidy: {
		title: 'Tidy up',
		merge: 'Merge with another account',
		delete: 'Delete account'
	},
	merge: {
		pick: (n: string) => `Merge ${n} with…`,
		nights: (c: number) => `${c} night${c === 1 ? '' : 's'}`,
		title: (n: string, o: string) => `Merge ${n} into ${o}?`,
		body: (o: string) => `Nights, playlists and phones move to ${o}.`,
		// The merge keeps `into`'s login: `n`'s admin login is dropped, or moves when `into` has none (#4901).
		losesAdmin: (n: string) => `${n}'s admin power is dropped.`,
		movesAdmin: (o: string) => `Admin power moves to ${o}.`,
		yes: 'Merge'
	},
	del: {
		title: (n: string) => `Delete ${n}'s account?`,
		body: 'Their kept nights and playlists go for good, and their phones are signed out.',
		yes: 'Delete account'
	},
	// §11's edge cases.
	lastAdminLogin: 'Admin will need the key from then on.',
	selfDelete: 'This browser stays signed in with the key.',
	changed: 'This account changed. Here it is now.',
	gone: 'Account deleted',
	backTo: 'Back to Accounts',
	busy: 'Being merged or deleted · Try again soon'
} as const;

// A-19 Rooms (screens/admin/INDEX.md, ENC-ADMM-519).
export const rooms = {
	title: 'Rooms',
	none: 'No room is open',
	// `here` counts phones connected now, not everyone who joined tonight (#5202).
	people: 'Phones connected now',
	host: 'Host',
	noHost: 'No host',
	locks: (list: string[]) => `${list.join(', ')} locked`,
	lockAll: 'Everything locked',
	control: {
		skip: 'Skip',
		playback: 'Playback',
		sound: 'Key and guide',
		line: 'Line',
		settings: 'Settings',
		phases: 'Phases',
		crates: 'Crates',
		screens: 'Screens',
		people: 'People',
		night: 'End the night'
	} satisfies Record<RoomControl, string>,
	release: 'Release host',
	confirmTitle: (name: string) => `Release ${name} as host?`,
	confirmBody: (code: string) => `Room controls open to everyone in ${code}.`,
	released: (name: string) => `${name} is no longer host`,
	failed: "Couldn't release the host. Try again.",
	note: "Admin isn't the host. Take host from your own phone like anyone."
} as const;
