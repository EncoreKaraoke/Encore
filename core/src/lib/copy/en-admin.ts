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
		copy: { label: 'Copy', done: 'Copied' }
	}
} as const;
