// AR-37a / R18 / GAP-A05: admin-only strings, imported only by src/lib/admin/** and src/routes/admin/**.
// Admin screen PRs add their keys under admin.<screen>. Shared fail.* / box.* / notice.* stay in en.ts.

export const t = {
	admin: {
		// screens/admin/00-shell.md ADM-SH-21, ADM-SH-22
		conn: {
			title: 'Reconnecting…',
			line: "Can't reach the box. Changes are off until it's back. Ready songs keep playing in the room.",
			back: 'Connected',
			disabled: 'Reconnecting… Changes are off until the box is back.'
		},
		copy: { label: 'Copy', done: 'Copied' },
		// ADM-SH-13 (AR-29): the toast when a stashed draft comes back after sign-in.
		common: { draftRestored: 'Your unsaved changes are back' },
		// A-04 §8: the keys the gate's sign-in sequence uses (ENC-ADMA-001). The rest of A-04's keys land with A-04.
		signIn: {
			title: 'Server admin',
			docTitle: 'Server admin · Encore',
			keyLabel: 'Admin key',
			submit: 'Sign in',
			submitting: 'Signing in…',
			wrongKey: "That's not the admin key. Check you copied all of it, or open the admin link from the log.",
			unreachable: "Couldn't reach the box · Try again",
			linkTitle: 'Signing you in…',
			linkLine: 'Checking the admin link. The key has been taken out of the address bar.',
			expiredTitle: 'You were signed out',
			expiredLine: 'Your admin session ran out. Paste the key again, or open the admin link from the log.'
		}
	}
} as const;
