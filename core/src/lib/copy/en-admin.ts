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
		// A-04 §8: the banner after a session runs out (AR-29). The rest of A-04's keys land with A-04.
		signIn: {
			expiredTitle: 'You were signed out',
			expiredLine: 'Your admin session ran out. Paste the key again, or open the admin link from the log.'
		}
	}
} as const;
