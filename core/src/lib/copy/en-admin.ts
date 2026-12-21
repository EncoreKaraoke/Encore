// AR-37a / R18 / GAP-A05: admin-only strings, imported only by src/lib/admin/** and src/routes/admin/**.
// Admin screen PRs add their keys under admin.<screen>. Shared fail.* / box.* / notice.* stay in en.ts.
// Each screen's words live in copy/admin/<area>.ts; this file puts them together, in the order `t.admin` has always
// had, so admin code keeps importing `t` from here.
import { about, network, rules, sources, storage, tvExtras } from './admin/box';
import { access, keyHelp, signIn } from './admin/access';
import { home } from './admin/home';
import { log, metrics } from './admin/metrics';
import { account, accounts, rooms } from './admin/people';
import { common, conn, copy, drawer, more, parts, pulse, queue, role, shell } from './admin/shell';
import { banned, library, songFix, tags } from './admin/songs';
import { jobs, profile, test, worker, workers } from './admin/workers';
import { keepDots } from './sep';

// #3732: every " · " keeps its dot with the item before it when the line wraps (sep.ts).
export const t = keepDots({
	admin: {
		conn,
		copy,
		shell,
		pulse,
		queue,
		drawer,
		more,
		tags,
		home,
		role,
		accounts,
		account,
		access,
		common,
		metrics,
		log,
		parts,
		songFix,
		banned,
		library,
		workers,
		rooms,
		about,
		network,
		storage,
		tvExtras,
		sources,
		test,
		rules,
		profile,
		worker,
		jobs,
		keyHelp,
		signIn
	}
} as const);
