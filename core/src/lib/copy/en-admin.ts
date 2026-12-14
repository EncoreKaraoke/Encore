// AR-37a / R18 / GAP-A05: admin-only strings, imported only by src/lib/admin/** and src/routes/admin/**.
// Admin screen PRs add their keys under admin.<screen>. Shared fail.* / box.* / notice.* stay in en.ts.
import type { RoomControl } from '$lib/contract';
import { keepDots } from './sep';
import { byArtist, plural } from './format';

type BlockedJob = 'fetch' | 'stems' | 'align';
/** A-07's banner and the drawer: "No worker online can download, split or time songs." (#5202). */
function noneCan(jobs: readonly BlockedJob[]): string {
	const verb = { fetch: 'download', stems: 'split', align: 'time' };
	const words = jobs.map((j) => verb[j]);
	const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words.at(-1)}` : (words[0] ?? '');
	return `No worker online can ${list} songs`;
}

// #3732: every " · " keeps its dot with the item before it when the line wraps (sep.ts).
export const t = keepDots({
	admin: {
		// screens/admin/00-shell.md ADM-SH-21, ADM-SH-22
		conn: {
			title: 'Reconnecting…',
			line: "Can't reach the box",
			back: 'Connected again',
			disabled: 'Reconnecting…'
		},
		// With no clipboard (plain http) the text is selected for a copy by hand, and the label still says `done`.
		copy: { label: 'Copy', done: 'Copied' },
		// screens/admin/00-shell.md §2 and §5: the two shells, the pill, the box drawer and the More hub (ENC-ADMA-003).
		shell: {
			brand: 'Encore',
			serverAdmin: 'Server admin',
			admin: 'Admin',
			signedInUntil: (date: string) => `Signed in until ${date}`,
			backToParty: 'Back to the party',
			party: 'Party',
			navLabel: 'Admin areas',
			tabsLabel: 'Admin',
			docTitle: (screen: string) => `${screen} · Server admin · Encore`,
			groups: { box: 'Box', songs: 'Songs', server: 'Server', people: 'People', access: 'Access', later: 'Later' },
			rows: {
				home: 'Admin home',
				workers: 'Workers',
				profile: 'Model profile',
				library: 'Library',
				metrics: 'Processing metrics',
				bannedSongs: 'Banned songs',
				storage: 'Storage',
				network: 'Network and joining',
				sources: 'Sources',
				rules: 'Song-making rules',
				tvExtras: 'TV extras',
				accounts: 'Accounts',
				access: 'Admin access',
				rooms: 'Rooms',
				about: 'About',
				tags: 'Tag songs'
			},
			tabs: { status: 'Status', box: 'Box', songs: 'Songs', more: 'More' },
			badge: {
				cantMake: "Can't make songs",
				toCheck: (n: number) => `${n} to check`,
				reports: (n: number) => `${n} ${n === 1 ? 'report' : 'reports'}`,
				low: 'Low',
				http: 'http',
				turnedOff: 'Turned off'
			},
			dot: {
				cantMake: ", new songs can't be made",
				toCheck: (n: number) => `, ${n} to check`,
				reports: ', lyrics reports',
				needsYou: ', needs you'
			}
		},
		// §5.2
		pulse: {
			noWorker: 'No worker connected',
			noWorkerAnd: (n: number) => `No worker connected · ${n} more to check`,
			blocked: "New songs can't be made",
			making: (n: number) => (n === 1 ? '1 song being made' : `${n} songs being made`),
			nothing: 'Nothing being made',
			offline: (n: number) => (n === 1 ? ' · 1 worker offline' : ` · ${n} workers offline`),
			missing: (n: number) => ` · ${plural(n, 'model', 'models')} missing`,
			storageLow: ' · storage low',
			line2: (waiting: number, failed: number) => `${waiting} waiting · ${failed} failed today`,
			workersUp: (up: number, all: number) => ` · ${up} of ${plural(all, 'worker', 'workers')} up`,
			cantMake: "Can't make songs · ",
			toCheck: (n: number) => `${n} to check`,
			allGood: 'All good',
			label: (line1: string, line2: string) => `The box right now: ${line1}. ${line2}. Open details`
		},
		// §5.4: one job's line in A-06, the drawer, A-23 and A-24.
		queue: {
			// No percent before the worker sends one: a stage with no progress read "0%" as if stuck (#5202).
			finishing: (worker: string, pct: number) => `${worker}${pct ? ` · ${pct}%` : ''} · finishes, then stops`,
			running: (worker: string, pct: number) => (pct ? `${worker} · ${pct}%` : worker),
			started: (worker: string, ago: string) => `${worker} · started ${ago}`,
			// Beside the "On hold" chip, so the line doesn't say it again (00-shell §5.4).
			onHold: (job: string) => `No worker ${job}`,
			jobs: { fetch: 'downloads songs', stems: 'splits the voice', align: 'times the lyrics' },
			noneCan,
			chip: { finishing: 'Finishing', running: 'Running', onHold: 'On hold', waiting: 'Waiting' },
			forName: (name: string) => `For ${name}`,
			nobody: 'Picked by nobody yet'
		},
		// §5.3
		drawer: {
			title: 'The box right now',
			workers: (up: number, all: number) => `Workers · ${up} of ${all} up`,
			// §5.3.2: the banner is this title alone (#4868).
			blocked: (jobs: readonly BlockedJob[]) => noneCan(jobs),
			making: (r: number, w: number) => `Being made · ${r} running, ${w} waiting`,
			nothingMade: 'Nothing is being made',
			failed: (n: number) => `Failed today · ${n}`,
			allFailures: 'All failures',
			nothingFailed: 'Nothing failed today',
			key: 'Admin key',
			access: 'Admin access',
			device: { gpu: 'GPU', cpu: 'CPU' },
			pct: (n: number) => `${n}%`,
			status: { offline: 'Offline', problem: 'Model missing' }
		},
		// §5.5
		more: {
			title: 'Settings',
			groups: { making: 'Making songs', box: 'The box', people: 'People', access: 'Access', later: 'Later' },
			// The only helper lines (lean: a row carries one only when it is data).
			storage: (gb: string) => `${gb} GB left`,
			about: 'About this box',
			rooms: (host: string) => `${host} is host`,
			noHost: 'No host',
			key: "Where's my admin key?"
		},
		// A-22 Tag songs (a P2 stub): the songs' tags, read only; tagging by hand is the Later part.
		tags: {
			sub: 'The moods and genres your songs carry.',
			later: 'Later',
			none: 'No song has tags yet',
			more: (n: number) => `And ${n} more`
		},
		// A-06 §8 Admin home. The summary is A-07's (`workers.summary`), the same sentence.
		home: {
			title: 'Admin home',
			glance: {
				title: 'At a glance',
				workers: 'Workers',
				online: (up: number, all: number) => `${up} of ${all} online`,
				cantMake: " · can't make songs",
				modelMissing: ' · 1 model missing',
				making: 'Being made',
				running: (r: number, w: number) => `${r} running · ${w} waiting`,
				onHold: (r: number, w: number) => `${r} running · ${w} on hold`,
				failed: 'Failed today',
				failedN: (n: number) => (n === 1 ? '1 attempt failed or retried' : `${n} attempts failed or retried`),
				none: 'Nothing failed',
				key: 'Admin key and link'
			},
			needs: {
				title: 'Needs you',
				noWorker: {
					title: 'No worker connected',
					fix: 'How to start a worker'
				},
				blocked: {
					title: (job: string) => `No worker ${job}`,
					line: "New songs can't be made",
					fix: 'Open Workers'
				},
				offline: {
					title: (w: string) => `${w} is offline`,
					line: (ago: string) => `Last seen ${ago}`,
					fix: (w: string) => `Open ${w}`
				},
				offlineMany: {
					title: (n: number) => `${n} workers are offline`,
					line: (names: string, k: number) => (k ? `${names} and ${k} more` : names),
					fix: 'Open Workers'
				},
				missing: {
					title: (w: string) => `${w} can't run its stem model`,
					line: (m: string) => `${m} isn't on this worker`,
					fix: 'Pick a model'
				},
				storage: {
					title: 'Storage is nearly full',
					line: (free: string, stop: number) => `${free} GB left · new songs stop at ${stop} GB`,
					fix: 'Clear space'
				},
				http: {
					title: 'Phones join over plain http',
					line: 'Copy link, screen awake and TV key change need https',
					fix: 'How to fix'
				},
				tvExtraOff: { fix: 'Open TV extras' },
				failed: {
					title: (song: string) => `${song} couldn't be made`,
					// The lean line (fail.ts `failLine`) on A-06, A-23 and A-24: "{Job} on {worker}: {reason}", then who waited.
					at: (job: string, w: string, reason: string) => `${job} on ${w}: ${reason}`,
					kept: (at: string, singer: string) => `${at} · ${singer} kept their spot`,
					swap: (song: string) => `, picked ${song}`,
					nobody: (at: string) => `${at} · nobody was waiting`,
					fix: 'Open its log',
					// admin.js:158; a hung try in the log's own words (R5-141).
					reason: {
						'out-of-memory': 'out of memory',
						hung: 'stopped: no progress for 10 min',
						'worker-lost': 'the worker dropped off',
						'rate-limited': 'YouTube said too many requests',
						removed: 'the video was removed',
						silent: 'no voice found'
					} as Record<string, string>
				},
				ask: {
					title: (name: string, check: string) => `${name} asked about ${check}`,
					fix: 'Open Workers',
					seen: 'Mark as seen'
				},
				reports: {
					title: (n: number) => `${n} lyrics problems reported`,
					fix: 'Open reports'
				},
				allGood: { title: 'Everything is ready' },
				someone: 'A guest'
			},
			hide: 'Hide on phones tonight',
			unhide: 'Show on phones again',
			hiddenTag: (name: string, role: string) => `Hidden on phones by ${name} (${role})`,
			hidden: {
				title: 'Hidden on phones',
				row: (name: string, role: string, time: string) => `By ${name} (${role}) at ${time}`,
				again: 'Show it again'
			},
			check: { make: 'Making new songs', space: 'Room for new songs', join: 'Phones joining' },
			toast: {
				hidden: 'Hidden on phones tonight',
				shown: 'Showing on phones again',
				seen: 'Marked as seen',
				failed: "Couldn't save · Try again"
			},
			making: {
				title: 'Making right now',
				all: 'All metrics',
				none: 'Nothing being made',
				// admin.js:531
				job: {
					fetch: 'Download',
					stems: 'Split the voice',
					align: 'Time the lyrics',
					'stems-upgrade': 'Better stems',
					'stems-remake': 'Re-make sound',
					'align-remake': 'Re-make lyrics',
					shift: 'Make a key'
				},
				line: (job: string, sub: string) => (sub ? `${job} · ${sub}` : job)
			},
			box: {
				title: 'The box',
				made: 'Songs made this week',
				typical: 'Typical time to ready',
				// Where the two numbers would be when /api/admin/metrics failed (§5 Error).
				both: 'Songs made this week, typical time to ready',
				room: 'Room for songs',
				left: (gb: string) => `${gb} GB left`,
				host: "Tonight's host",
				noHost: 'Nobody yet',
				noRoom: 'No room open',
				version: 'Version',
				loadError: "Couldn't load this",
				retry: 'Try again'
			},
			first: {
				title: 'First run',
				tag: (done: number) => `${done} of 3 done · 1 optional`,
				state: { todo: 'To do', optional: 'Optional', after: 'After step 1', done: 'Done' },
				s1: { title: '1. Connect a worker', fix: 'Open Workers' },
				s2: {
					title: '2. Check the models',
					line: 'Defaults: Demucs, word-by-word timing, Whisper base',
					fix: 'Open Model profile'
				},
				s3: { title: '3. Test the worker', line: 'A 20-second sample, not saved', fix: 'Test a worker' },
				s4: {
					title: '4. Check phones can reach the box',
					line: (origin: string | null) => (origin ? `Guests open ${origin}` : 'No join address yet'),
					fix: 'Check the join address'
				},
				testOff: 'Connect a worker first',
				note: 'TV, sound and a test song: Room settings › Ready for tonight, on any phone.'
			}
		},
		role: { host: 'host', admin: 'admin' },
		// A-17 §8 Accounts.
		accounts: {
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
		},
		// A-18 §8 `admin.account.power.*`, the switch A-17 carries too (#2096), and its confirm (R4B-01).
		account: {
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
		},
		// A-20 §8.
		access: {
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
		},
		// ADM-SH-13 (AR-29): the toast when a stashed draft comes back after sign-in.
		// S-03 and S-02's titles, inside the admin pane (00-shell §7).
		common: {
			draftRestored: 'Your unsaved changes are back',
			// ADM-SH-23: any Undo the server refused or never got.
			undoFailed: "Couldn't undo · Try again",
			notFound: "That doesn't exist",
			error: 'Something broke',
			// S-02, for the pages that wait on the channel when its first snapshot never comes.
			loadFailed: "Couldn't load this",
			retry: 'Try again',
			// A-23 §8 `admin.common.dur.*` (admin.js:37-44): a duration as the admin reads it.
			dur: {
				s: (s: number) => `${s} s`,
				m: (m: number) => `${m} min`,
				ms: (m: number, s: number) => `${m} min ${s} s`,
				hm: (h: number, m: number) => `${h} h ${m} min`,
				none: '–'
			},
			// admin.js:55 `when`: a time today, else its day.
			when: {
				today: (clock: string) => `Today ${clock}`,
				day: (day: string, clock: string) => `${day}, ${clock}`
			},
			// admin.js:45-51
			ago: {
				now: 'just now',
				min: (n: number) => `${n} min ago`,
				hours: (h: number, m: number) => (m ? `${h} h ${m} min ago` : `${h} h ago`),
				days: (d: number) => (d === 1 ? '1 day ago' : `${d} days ago`)
			}
		},
		// A-23 §8 Processing metrics (#2099); `legend`, `part`, `trend` and `spark.open` are the metrics parts' too.
		metrics: {
			title: 'Processing metrics',
			about: 'From the job log, one row per attempt.',
			aboutSummary: 'About these numbers',
			filter: {
				title: 'Filter',
				range: 'Date range',
				today: 'Today',
				d7: '7 days',
				d30: '30 days',
				worker: 'Worker',
				allWorkers: 'All workers',
				gpu: '(GPU)',
				cpu: '(CPU)',
				model: 'Model',
				allModels: 'All models',
				type: 'Job type',
				allJobs: 'All jobs',
				export: 'Export',
				csv: 'Download CSV',
				attempts: (n: number) => `${n} attempts`,
				more: (k: number) => (k ? `More filters (${k} on) and CSV` : 'More filters and CSV')
			},
			ov: {
				title: 'Overview',
				today: 'Songs made today',
				week: 'This week',
				inFilter: 'In this filter',
				median: 'Median time to ready',
				p90: (d: string) => `9 in 10 songs ready within ${d}`,
				ok: 'Succeeded',
				okOf: (a: number, b: number) => `${a} of ${b} songs`,
				failed: 'Failed',
				failedLine: (g: number, f: number) =>
					`${plural(g, 'song', 'songs')} not ready, ${plural(f, 'attempt', 'attempts')} failed or retried`,
				tooFew: 'Under 10 songs: averages are rough',
				pct: (p: number) => `${p}%`
			},
			time: {
				title: 'Where the time goes',
				typical: 'Typical song',
				inside: 'Inside each step',
				step: 'Step',
				part: 'Part',
				runs: 'Runs',
				avg: 'Average'
			},
			who: {
				title: 'By worker and by model',
				gpuBanner: (x: string) => `GPU splits stems ${x}× faster than CPU`,
				gpuLine: (g: string, c: string) => `GPU ${g}× song length · CPU ${c}×`,
				perWorker: 'Per worker',
				worker: 'Worker',
				device: 'Device',
				jobs: 'Jobs',
				download: 'Download',
				stems: 'Stems',
				lyrics: 'Lyrics',
				speed: 'Stems speed',
				failures: 'Failures',
				none: 'None',
				failedN: (n: number) => `${n} failed`,
				stemModels: 'Stem models',
				readers: 'Lyrics readers',
				model: 'Model',
				runs: 'Runs',
				avg: 'Average',
				modelSpeed: 'Speed',
				on: 'On',
				xSong: (x: string) => `${x}× song`,
				whisper: (size: string) => `Whisper ${size}`,
				notRecorded: 'Not recorded'
			},
			queue: {
				title: 'Queue right now',
				none: 'Nothing being made',
				started: (d: string) => `started ${d} ago`,
				waiting: (d: string) => `waiting ${d}`
			},
			fails: {
				title: 'Failures',
				none: 'No failures',
				/** After the song's title: " · Split the voice · try 2". */
				step: (job: string, n: number) => ` · ${job} · try ${n}`,
				showAll: (n: number) => `Show all ${n}`,
				more: 'Show more',
				remake: 'Re-make',
				// While the request is on its way: Queued only once the box said yes.
				queuing: 'Queuing…',
				queued: 'Queued',
				toast: (title: string) => `Re-make of ${title} queued`,
				failed: "Couldn't re-make it · Try again",
				neverMade: (title: string) =>
					`${title} was never made, so there is nothing to re-make · Pick it on a phone to make it`,
				retried: 'Retried',
				failedChip: 'Failed'
			},
			legend: { wait: 'Waiting or failed tries (striped)', fetch: 'Download', stems: 'Stems', lyrics: 'Lyrics' },
			part: { wait: 'Waiting', fetch: 'Download', stems: 'Stems', lyrics: 'Lyrics' },
			trend: {
				title: 'Songs made per day',
				heading: 'Trends',
				made: 'Made',
				notMade: 'Not made (striped)',
				day: (d: string, a: number, b: number) => `${d}: ${a} made, ${b} not`
			},
			spark: {
				title: (n: number) => `Charts · last ${n} days`,
				trend: 'Songs made per day',
				trendNow: (today: number, n: number) => `${today} today · ${n} in this filter`,
				time: 'Time to ready',
				timeNow: (d: string) => `Median ${d}`,
				fails: 'Failed or retried',
				failsNow: (today: number, n: number) => `${today} today · ${n} in this filter`,
				who: 'By worker and model',
				whoNow: (x: string) => `GPU splits stems ${x}× faster than CPU`,
				whoNone: 'Jobs, speed and failures per worker',
				perDay: (v: string) => `Per day: ${v}`,
				medianDay: (v: string) => `Daily median in seconds: ${v}`,
				noneDay: 'none',
				perWorker: 'Jobs per worker',
				open: 'Open the chart'
			},
			noMatch: 'No jobs match these filters',
			noData: 'No songs made yet. Numbers show up after the first song is ready.',
			csvToast: (f: string, n: number) => `Downloaded ${f} · ${n} attempts`,
			csvFailed: "Couldn't download the CSV · Try again",
			loadFailed: "Couldn't load this",
			retry: 'Try again'
		},
		// A-24 §8 Song making log (#2100); its failure sentence is A-06's (`home.needs.failed`, decision 3).
		log: {
			back: 'Processing metrics',
			// The h1 until the song lands, so focus never meets an empty heading.
			loading: 'Song making log',
			sub: (artist: string, len: string, n: number) =>
				[artist, `${len} long`, n === 1 ? 'sung once' : `sung ${n} times`].filter(Boolean).join(' · '),
			fix: 'Fix this song',
			cant: { title: "Couldn't be made" },
			now: (job: string, line: string) => (line ? `Now: ${job} · ${line}` : `Now: ${job}`),
			nowLine: (who: string, stage: string | null) => (stage ? `${who} · step ${stage}` : who),
			run: {
				title: (n: number, when: string) => `Run ${n} · ${when}`,
				ready: (d: string) => `Ready in ${d}`,
				making: 'Being made',
				notReady: 'Not ready'
			},
			result: { ready: 'Ready', retried: 'Retried', failed: 'Failed' },
			col: {
				step: 'Step',
				worker: 'Worker',
				model: 'Model',
				waited: 'Waited',
				took: 'Took',
				result: 'Result',
				error: 'Error'
			},
			try: (n: number) => ` · try ${n}`,
			workerCell: (w: string, dev: string, threads: number | null) =>
				threads ? `${w} · ${dev}, ${threads} threads` : `${w} · ${dev}`,
			// The worker cell's second line: the boot settings this step used, grouped per engine; a value set by hand
			// says so where it stands, and an unmarked one was picked.
			set: {
				atOnce: (n: number) => `${n} at once`,
				noWarmup: 'no warm-up',
				demucs: (parts: string) => `demucs ${parts}`,
				jobs: (n: number) => `${n} ${n === 1 ? 'job' : 'jobs'}`,
				keptLoaded: 'kept loaded',
				perSong: 'loaded per song',
				vad: (threads: string) => `voice detection ${threads}`,
				whisper: (parts: string) => `whisper ${parts}`,
				threads: (n: number) => `${n} ${n === 1 ? 'thread' : 'threads'}`,
				batch: (n: number) => `batch ${n}`,
				byHand: (s: string) => `${s} by hand`,
				// The first line's own settings, when one was set by hand.
				names: { device: 'device', backend: 'backend', threads: 'threads' }
			},
			align: (size: string, mode: string, aligner: string) => `Whisper ${size}, ${mode}, ${aligner}`,
			forced: 'word by word',
			lines: 'line by line',
			download: 'YouTube (yt-dlp)',
			// admin-data.js `models.aligner`, without "(default)" (R4B-20); an id not here reads as itself.
			aligners: {
				HUBERT_ASR_LARGE: 'HuBERT large',
				HUBERT_ASR_XLARGE: 'HuBERT extra large',
				WAV2VEC2_ASR_LARGE_960H: 'wav2vec 2 large',
				MMS_FA: 'MMS (many languages)'
			} as Record<string, string>,
			inside: 'Inside each step',
			noLog: 'Made before the job log',
			gone: 'Not in the library',
			backTo: 'Back to Processing metrics',
			older: (n: number) => `Show older runs (${n})`
		},
		// 00-shell §6: the shared admin parts (src/lib/admin/parts/).
		parts: {
			needsYou: { ok: 'Ready', warn: 'Check', no: 'Not ready', info: 'New', off: 'Off' },
			errorLine: { more: 'Show the whole error', less: 'Show less' },
			device: { gpu: 'GPU', cpu: 'CPU' },
			// A-11 §3: the phone's Songs tab switcher.
			songsSwitch: { label: 'Songs', library: 'Library', metrics: 'Processing' }
		},
		// A-12 §8 Song fix (#2090).
		songFix: {
			back: 'Library',
			which: {
				title: 'Which lyrics',
				lrclib: 'LRCLIB, synced',
				captions: 'Captions from the video',
				asr: 'Heard by Whisper'
			},
			timing: {
				title: 'Timing',
				label: 'Move all the words',
				earlier: 'Earlier',
				later: 'Later',
				value: (tenths: number) => `${tenths > 0 ? '+' : tenths < 0 ? '−' : ''}${(Math.abs(tenths) / 10).toFixed(1)} s`
			},
			words: {
				title: 'Fix the words',
				line: (n: number) => `Line ${n}`,
				showAll: (n: number) => `Show all ${n} lines`,
				// #3544: a song with no lyrics says why, and takes a pasted sheet the worker times.
				why: {
					'asr-offline': "No lyrics: the karaoke maker was offline, so it couldn't listen for the words.",
					'asr-babble': "No lyrics: the karaoke maker couldn't make out the words.",
					none: 'No lyrics found for this song.'
				},
				paste: 'Paste the lyrics',
				pasteHint: 'One line per sung line'
			},
			save: 'Save the lyrics',
			saving: 'Saving…',
			discard: 'Discard changes',
			changeToSave: 'Change something to save',
			// §5 Dirty: leaving with an unsaved draft.
			leave: {
				title: 'Leave without saving?',
				body: 'Your changes to the lyrics will be lost.',
				yes: 'Leave'
			},
			saved: 'Lyrics saved',
			noLyrics: 'No lyrics yet.',
			/** Timing's reason when there is no source to pick: the paste is the way in. */
			noLyricsNoSource: 'Paste them below, or re-make the lyrics.',
			loadError: "This song didn't load.",
			retry: 'Try again',
			sub: (artist: string, len: string, madeWith: string) => [artist, len, madeWith].filter(Boolean).join(' · '),
			state: {
				ready: 'Ready',
				prep: 'Made when picked (~2 min)',
				cant: "Couldn't be made",
				making: 'Being made',
				waiting: 'Waiting',
				held: 'On hold'
			},
			madeWith: {
				done: (m: string, w: string) => `${m} on ${w}`,
				align: (w: string) => ` · lyrics on ${w}`,
				unknown: 'Made before the job log'
			},
			report: {
				title: (name: string, what: string) => `${name} reported: ${what}`,
				line: (l: string | undefined, note: string | undefined, ago: string) =>
					[l ? `At "${l}".` : '', note ?? '', ago].filter(Boolean).join(' ')
			},
			remake: {
				title: 'Make it again',
				using: 'Using',
				sound: 'Re-make the sound',
				lyrics: 'Re-make the lyrics',
				queued: 'Re-make queued',
				queuedHeld: 'Re-make queued · waits for a worker',
				noWorker: 'No worker online. Re-makes wait until one is.'
			},
			song: {
				title: 'This song',
				rename: 'Rename',
				keep: 'Keep',
				keepHelp: 'Never cleared to save space',
				log: 'Song making log',
				delete: 'Delete from the library'
			},
			renameSheet: { title: 'Rename song', label: 'Title', save: 'Save' },
			renamed: 'Renamed',
			kept: 'Kept',
			notKept: 'No longer kept',
			del: {
				title: (title: string) => `Delete ${title}?`,
				body: 'Its files go, and it leaves every line, crate and playlist.',
				yes: 'Delete song',
				done: (title: string) => `Deleted ${title}`,
				// #4994: the server's refusals, said as what to do.
				kept: "Can't delete a kept song · Turn Keep off first",
				queued: "Can't delete it while it's in tonight's line"
			},
			failed: "Couldn't save · Try again",
			gone: 'Not in the library',
			// §7 `409 stale`: another admin saved first; Reload reads their lyrics over the draft.
			stale: 'Someone else changed these lyrics.',
			reload: 'Reload',
			/** The page's own name, the title while there is no song to name it. */
			title: 'Song fix'
		},
		// A-26 Banned songs (#2282): spec §8, less text (the built-in line and the empty state drop what a chip or a
		// button already says).
		banned: {
			title: 'Banned songs',
			sub: 'Nobody can queue these',
			group: 'Banned on this box',
			rule: 'Matches title and artist, so live and remastered versions count',
			builtin: 'Built in',
			builtinSub: 'Has its own line',
			builtinAllowedSub: 'Anyone can queue it',
			allow: 'Allow',
			allowLabel: (title: string) => `Allow ${title}`,
			// "else": the card sits under the built-in row (DL-BLD-83, #4896).
			empty: 'Nothing else banned. Brave.',
			add: 'Add a song',
			ban: 'Ban',
			banLabel: (title: string, artist: string) => `Ban ${byArtist(title, artist)}`,
			banned: 'Banned',
			removeWord: 'Remove',
			remove: (title: string, artist: string) => `Remove ${byArtist(title, artist)} from banned songs`,
			search: {
				placeholder: 'Song or artist',
				noMatch: (q: string) => `No song in the library matches "${q}".`
			},
			toast: {
				banned: (title: string) => `${title} is banned`,
				allowed: (title: string) => `${title} is allowed again`
			},
			full: "That's the most this box can ban (200).",
			lines: {
				group: 'What the phone says',
				helper: 'One at random for your bans',
				label: 'New line',
				placeholder: 'Write a new line',
				add: 'Add line',
				removeLine: (line: string) => `Remove “${line}”`,
				lastOne: 'The phone needs at least one line.',
				reset: 'Back to the default lines',
				resetConfirm: {
					title: 'Use the default lines?',
					body: 'Your own lines are replaced with the 8 defaults.',
					yes: 'Use the defaults'
				},
				toast: { added: 'Line added', removed: 'Line removed', reset: 'Back to the 8 default lines' }
			},
			lineBad: 'Lines can be 1 to 60 characters.',
			linesFull: "That's the most lines the phone can have (50).",
			loadFailed: "Couldn't load this",
			retry: 'Try again',
			failed: "Couldn't save · Try again"
		},
		// A-11 (#2893, the seed): the old Ready shelf's Manage; the rest of the screen comes in phase 7.
		library: {
			title: 'Library',
			// A-11 §8.
			sub: (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`,
			viewLabel: 'View',
			view: { songs: 'Songs', reports: (n: number) => `Lyrics reports (${n})` },
			find: 'Find a song',
			placeholder: 'Song or artist',
			rescan: 'Look for new files',
			rescanning: 'Looking…',
			rescanFound: (n: number) => `Found ${n} new ${n === 1 ? 'file' : 'files'}`,
			rescanSkipped: (names: readonly string[]) =>
				`${names.length === 1 ? "1 file couldn't" : `${names.length} files couldn't`} be read: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ', …' : ''}`,
			rescanNone: 'No new files',
			filterLabel: 'Filter',
			filter: { all: 'All', problem: 'Needs a fix', making: 'Being made', kept: 'Kept' },
			meta: (artist: string, len: string, mb: number) => [artist, len, `${mb} MB`].filter(Boolean).join(' · '),
			kept: 'Kept',
			noLyrics: 'No lyrics',
			reports: (n: number) => `${n} lyrics ${n === 1 ? 'report' : 'reports'}`,
			log: 'Log',
			noMatch: (q: string) => `No songs match "${q}"`,
			noneFilter: 'No songs in this filter',
			empty: 'No songs yet',
			reportsNone: 'No open reports',
			report: {
				title: (song: string, what: string) => `${song} · ${what}`,
				line: (l: string) => `Line: "${l}"`,
				fix: 'Fix the lyrics',
				dismiss: 'Not a problem',
				closed: 'Report closed'
			},
			loadError: "Couldn't load this",
			retry: 'Try again',
			failed: "That didn't work. Try again.",
			offline: "You're offline",
			more: 'Show more',
			undo: 'Undo'
		},
		// A-07 §8: the page, then the parts WorkerRow renders. The empty note's {code} parts are split out.
		workers: {
			title: 'Workers',
			summary: (n: number, gpu: number, offline: number, made: number, waiting: number) =>
				`${n === 1 ? '1 worker' : `${n} workers`} · ${gpu} GPU · ${offline} offline · ${made} being made${waiting ? `, ${waiting} waiting` : ''}`,
			empty: {
				title: 'No workers connected',
				line: 'Start one:',
				// #5279: the Quickstart's own command, which runs from the repo root (compose's file is in docker/).
				cmd: './dev.sh compose --stems up -d',
				note: (url: string, tail: string) => [
					'On another computer, also set ',
					`ENCORE_CORE_URL=${url}`,
					' and ',
					'ENCORE_WORKER_TOKEN',
					' (',
					`---- ${tail}`,
					').'
				],
				/** With no worker token set up, a worker needs only the address. */
				noteNoToken: (url: string) => ['On another computer, also set ', `ENCORE_CORE_URL=${url}`, '.']
			},
			status: {
				working: 'Working',
				idle: 'Idle',
				offline: (ago: string) => `Offline · last seen ${ago}`,
				missing: 'Model missing',
				problem: (p: string) => `Has a problem: ${p}`
			},
			now: (what: string, title: string, pct: number | null) => `Now: ${what} ${title}${pct ? ` · ${pct}%` : ''}`,
			// `now` in the parts WorkerRow draws, so the title can be set in italics.
			nowLead: (what: string) => `Now: ${what} `,
			nowPct: (pct: number | null) => (pct ? ` · ${pct}%` : ''),
			job: { fetch: 'Download', stems: 'Stems', align: 'Lyrics' },
			/** What a working worker's "Now:" line says it's doing (`admin.js` `w.now.what`). */
			doing: { fetch: 'Downloading', stems: 'Splitting the voice', align: 'Timing the lyrics' },
			jobOff: (job: string) => `${job} off`,
			jobWhenBack: (job: string) => `${job} · when it's back`,
			badge: { changed: (n: number) => `${n} changed from default`, outdated: 'Needs an update' }
		},
		// A-19 Rooms (screens/admin/INDEX.md, ENC-ADMM-519).
		rooms: {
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
		},
		// A-21 About this box (a P2 stub): read only; each row names the env var that sets it.
		about: {
			title: 'About this box',
			sub: "Change these in the server's environment, then restart.",
			version: 'Version',
			listens: 'Listens on',
			join: 'Join address fallback',
			data: 'Data folder',
			media: 'Song folder',
			adminKey: 'Fixed admin key',
			cap: 'Storage cap',
			notSet: 'Not set',
			keyNotSet: 'New each start',
			set: 'Set',
			gb: (n: number) => `${n} GB`
		},
		// A-14 §8: Network and joining.
		network: {
			title: 'Network and joining',
			reach: {
				ok: 'Phones can reach the box',
				okLine: (t: string) => `Checked at ${t}`,
				no: "Phones can't reach the box",
				noLine: (a: string) => `This browser couldn't open ${a}.`,
				split: "The box reached itself; this browser couldn't.",
				none: "Phones can't join yet",
				noneLine: 'No join address. Set ENCORE_PUBLIC_ORIGIN, e.g. http://192.168.1.20:3000, and restart.',
				// #5280: the fix when this browser's address can be offered.
				use: (a: string) => `Use ${a}`
			},
			check: 'Check again',
			checking: 'Checking…',
			https: {
				ok: 'Secure address (https)',
				http: 'Phones join over plain http',
				httpLine: 'Copy link, screen awake and TV key change need https',
				fix: 'Set an https address'
			},
			address: {
				title: 'Join address',
				proxy: 'Through your https proxy',
				lan: 'This machine on the Wi-Fi',
				env: 'From ENCORE_PUBLIC_ORIGIN',
				here: "This browser's address",
				saved: 'Saved · the TV shows the new QR',
				// #4926's nit: the kept proxy address can be forgotten once another address is picked.
				forget: {
					row: 'Forget the proxy address',
					title: (a: string) => `Forget ${a}?`,
					body: 'It leaves the Join address list.',
					yes: 'Forget',
					// #5026: the address block it was in can go under the confirm, so a toast says it worked.
					done: 'Proxy address forgotten'
				}
			},
			join: {
				title: 'How guests join'
			},
			newCode: {
				group: 'Room code',
				row: 'Make a new one',
				title: 'Make a new room code?',
				body: 'Phones already in stay in; the old code ends.',
				yes: 'New code',
				done: (c: string) => `New code ${c}`
			},
			hiddenBy: (name: string, role: string) => `Hidden on phones by ${name} (${role})`,
			failed: "Couldn't save · Try again",
			loadFailed: "Couldn't load this",
			retry: 'Try again'
		},
		// A-13 §8: Storage.
		storage: {
			title: 'Storage',
			sub: (free: string, songs: number, used: string, cap: number, disk: string) =>
				`${free} GB left (about ${songs} songs) · ${used} of ${cap} GB cap used · disk ${disk} GB free`,
			// With no cap, what's left is the disk's free space, so the line doesn't say it twice (#5202).
			subNoCap: (free: string, songs: number, used: string) =>
				`${free} GB left (about ${songs} songs) · ${used} GB used`,
			diskFirst: 'the disk fills before the cap',
			low: { title: (stop: number) => `Storage is nearly full: new songs stop at ${stop} GB left` },
			hiddenBy: (name: string, role: string) => `Hidden on phones by ${name} (${role})`,
			using: 'What’s using space',
			meter: (pct: number) => `${pct}% of the cap used`,
			part: {
				audio: { label: 'Original audio', note: 'Never cleared' },
				derived: { label: 'Made files (stems, mixes)', note: 'Unsung for 90 days can go' },
				meta: { label: 'Lyrics and song facts' },
				thumbs: { label: 'Thumbnails', note: 'Cache, refills itself' }
			},
			// R5-110: one helper per row; the Back up chip stays (data loss).
			tag: { backup: 'Back up' },
			clear: {
				group: 'Clear space',
				row: (gb: string) => `Clear ${gb} GB of made files`,
				help: 'Thumbnails, and stems unsung for 90 days',
				confirmTitle: (gb: string) => `Clear ${gb} GB?`,
				confirmBody: (n: number) =>
					`Removes thumbnails and the made files of ${plural(n, 'song', 'songs')} unsung for 90 days; audio and lyrics stay.`,
				yes: 'Clear space',
				clearing: 'Clearing…',
				done: (gb: string) => `Cleared ${gb} GB`
			},
			cap: {
				label: 'Cap for songs',
				// §8 "Set by {code:ENCORE_MEDIA_MAX_GB}": the page draws the env name in mono after this.
				help: 'Set by',
				value: (gb: number) => `${gb} GB`,
				none: 'No cap'
			},
			nothing: 'Nothing to clear right now',
			partial: (gb: string) => `Cleared ${gb} GB · Some files were in use`,
			failed: 'Couldn’t clear space · Try again',
			loadFailed: "Couldn't load this",
			retry: 'Try again'
		},
		// A-25 §8: TV extras. `{extra}` is always a key's `label`, never the raw key. The sub says once what an extra is
		// and that the TV may turn one off (less text: §8's intro, the plate's title and the confirm's middle repeat it).
		tvExtras: {
			title: 'TV extras',
			sub: 'Heavier TV effects, off by default',
			chip: { autoOff: 'Turned off automatically' },
			// The auto-off plate: the chip says what happened, the plate where and when.
			autoOffWhere: (screen: string, time: string) => `${screen} · ${time}`,
			// A-06's Needs you row (D-48), which has no chip beside it, so it says both.
			autoOff: (extra: string) => `TV turned off ${extra} to stay smooth`,
			autoOffSub: (screen: string, time: string) => `${screen} · ${time}. Turn it back on to try again.`,
			// An extra this build has no name for (an unlisted one), so the raw key never shows.
			someExtra: 'an effect',
			backOn: 'Turn it back on',
			noScreen: 'No screen connected',
			confirm: {
				title: (extra: string) => `Turn on ${extra}?`,
				body: 'If the TV stutters, it switches this off by itself.',
				wasOff: (time: string, screen: string) => `It was turned off at ${time} on ${screen}.`,
				yes: 'Turn it on'
			},
			toast: {
				on: (extra: string) => `${extra} is on · watch the TV for a song`,
				off: (extra: string, fallback: string) => `${extra} is off · the TV shows ${fallback}`
			},
			// A zero part is left out: "0 animations" says nothing. A no-break space keeps "6 MB" on one line.
			budget: (layers: number, animations: number, heap: number) => {
				const nbsp = String.fromCharCode(0xa0);
				const parts = [
					layers ? `${layers} more ${layers === 1 ? 'layer' : 'layers'}` : '',
					animations ? `${animations} ${animations === 1 ? 'animation' : 'animations'}` : '',
					heap ? `${heap}${nbsp}MB` : ''
				].filter(Boolean);
				const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
				return list ? `Costs up to ${list} while it's on.` : '';
			},
			key: {
				beatVisualizer: {
					label: 'Beat visualizer',
					what: 'The moving bars behind the lyrics.',
					fallback: 'one static bar, painted once'
				},
				glowFlicker: {
					label: 'Glow flicker',
					what: 'Neon that breathes on plates, chips and rings.',
					fallback: 'the same glow, held steady at full strength'
				},
				denseCheers: {
					label: 'Dense cheers',
					what: 'A fountain of cheers, up to six names at once.',
					fallback: 'one cheer at a time, the rest added as +N'
				},
				hypeMeter: {
					label: 'Hype meter',
					what: 'A meter beside the cheers, and a flare when the room goes wild.',
					fallback: 'the cheer lane alone'
				},
				phaseCrossfade: {
					label: 'Phase crossfade',
					what: "The night's background fades over 8 seconds when the phase turns.",
					fallback: 'the background cuts, with one short fade over it'
				}
			} as Record<string, { label: string; what: string; fallback: string }>
		},
		// A-15 §8 (#2093): where songs and lyrics come from, as the workers report it.
		sources: {
			title: 'Sources',
			audio: { title: 'Audio', yt: 'YouTube (yt-dlp)' },
			yt: {
				ok: 'YouTube downloads work',
				history: 'Check history',
				okLine: (workers: string) => `Checked at start by ${workers}`,
				refusal: (ago: string) => ` · last "Too Many Requests" ${ago}, retried`,
				fail: 'YouTube check failed',
				failLine: (w: string) => `${w} reported:`
			},
			lyrics: {
				ok: 'Lyrics providers reachable',
				okLine: 'Captions, LRCmux, LRCLIB · Whisper if none answer',
				down: "Lyrics providers didn't answer",
				downLine: 'Whisper fills in (slower)'
			},
			env: {
				title: 'Set on each worker',
				annotate: 'Name songs with MusicBrainz',
				offline: 'Offline mode',
				providers: 'Lyrics providers',
				defaults: 'Defaults',
				on: 'On',
				off: 'Off',
				differs: 'Differs',
				offlineWorker: '(offline)',
				unknown: '–'
			},
			// §11: up to 3 names, then "and {n} more".
			names: (shown: string[], more: number) =>
				more > 0
					? `${shown.join(', ')} and ${more} more`
					: shown.length > 1
						? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
						: (shown[0] ?? ''),
			checking: 'Checking…',
			noWorker: 'No worker has checked yet',
			loadFailed: "Couldn't load this",
			retry: 'Try again'
		},
		// A-10 §8: Test this worker (a sheet over A-08).
		test: {
			title: (w: string) => `Test ${w}`,
			body: 'A 20-second sample; nothing is saved.',
			step: { fetch: 'Download the sample', stems: 'Split the voice', align: 'Time the lyrics' },
			waiting: 'Waiting',
			running: 'Running…',
			runningFor: (t: string) => `Running… ${t}`,
			pass: (t: string) => `Pass · ${t}`,
			fail: 'Fail',
			start: 'Start the test',
			testing: 'Testing…',
			done: 'Done',
			again: 'Test again',
			changeModel: 'Change the model',
			passed: 'Passed',
			failedAt: (step: string) => `Failed at ${step}`,
			nothingOn: 'Every job is off. Turn one on to test it.',
			cantStart: {
				offline: (w: string) => `Couldn't start the test: ${w} is offline.`,
				busy: (w: string) => `A test is already running on ${w}.`,
				making: (w: string) => `${w} is making a song for the room. Try again when it's done.`,
				failed: "Couldn't start the test."
			},
			droppedOff: (w: string) => `${w} went offline during the test.`
		},
		// A-16 §8 (#2094): the limits that keep workers from being swamped and the party from overflowing.
		rules: {
			title: 'Song-making rules',
			picking: {
				title: 'Picking songs',
				label: 'Songs per singer being made at once',
				help: "Ready songs don't count",
				noLimit: 'No limit'
			},
			rooms: {
				title: 'Rooms',
				label: 'Most phones in one party',
				now: (here: number, cap: number, code: string) => `${here} of ${cap} phones connected to ${code} now`,
				// "Set by {code:ENCORE_MAX_PHONES}": the page draws the env name in mono after this (DL-BLD-313).
				env: 'Set by',
				envNoLimit: "Set by the box's settings: no limit"
			},
			better: {
				title: 'Better copies',
				label: 'Re-process at higher quality',
				which: 'Which model for better copies'
			},
			bulk: {
				title: 'Old songs',
				row: (n: number, m: string) => `Re-make ${plural(n, 'song', 'songs')} made with ${m}`,
				rowMany: (n: number) => `Re-make ${plural(n, 'song', 'songs')} made with older models`,
				rowNone: 'Re-make old songs',
				confirmTitle: (n: number) => `Re-make ${plural(n, 'song', 'songs')}?`,
				confirmBody: "They're split again with today's profile, after the songs people pick.",
				// A-16 §4: with several old models, the confirm lists each with its count.
				model: (m: string, n: number) => `${m}: ${plural(n, 'song', 'songs')}`,
				yes: (n: number) => `Re-make ${plural(n, 'song', 'songs')}`,
				done: (n: number) => `${plural(n, 're-make', 're-makes')} queued`
			},
			bulkNone: "Every song uses today's profile",
			bulkHeld: 'No worker can take them now.',
			overCap: 'Full: new phones wait for a spot',
			toast: {
				cap: (n: number) => `Saved · rooms take up to ${n} people`,
				noCap: 'Saved · no limit on phones'
			},
			fewer: 'Fewer',
			more: 'More',
			failed: "Couldn't save · Try again",
			loadFailed: "Couldn't load this",
			retry: 'Try again'
		},
		// A-09 §8: the model profile every worker inherits.
		profile: {
			title: 'Model profile',
			sub: 'Defaults for every worker',
			noWorkers: 'No workers yet',
			// R5-105: shown only when the workers differ, "2 of 3 · 1 set their own"; the tail is for screen readers. A
			// worker's own value can equal this one (#3703), so not "changed".
			uses: (k: number, n: number) => `${k} of ${n}`,
			usesTail: ' workers use this',
			changed: (c: number) => ` · ${c} set their own`,
			upgrade: {
				label: 'Make a better copy later',
				help: (m: string) => `With ${m}`
			},
			rooms: {
				title: 'Rooms',
				label: 'Highest quality a room can pick',
				none: 'No limit',
				ft: 'Up to Demucs fine-tuned',
				fast: 'Up to Demucs (fastest)'
			},
			route: {
				title: 'Which worker gets a job',
				gpu: 'Send stem splitting to GPU workers first',
				cpu: 'Use a CPU worker after',
				sooner: 'Sooner',
				later: 'Later',
				min: (n: number) => `${n} min`
			},
			banner: { title: 'Songs already made keep their model', link: 'Re-make old songs in bulk' },
			noneHave: 'No online worker has this model',
			toast: { model: 'Saved · new jobs use it' }
		},
		// A-08 §8: one worker's page.
		worker: {
			back: 'Workers',
			test: 'Test this worker',
			rename: 'Rename',
			resetAll: (n: number) => `Reset ${n} to default`,
			forget: 'Forget this worker',
			// 00-shell §7: a region whose fetch failed says so in its own place.
			loadFailed: "Couldn't load this",
			retry: 'Try again',
			offline: (time: string, ago: string) => `Offline since ${time} (${ago})`,
			// #4134: it still runs jobs; core never turns an older worker away.
			outdated: 'Older than core. Update it.',
			notFoundTitle: 'Worker',
			notFound: 'Not connected or saved',
			backToWorkers: 'Back to Workers',
			machine: {
				title: 'Machine',
				device: 'Device',
				gpuMem: 'GPU memory',
				cpu: 'CPU',
				mem: 'Memory',
				version: 'Worker version',
				runsIn: 'Runs in',
				docker: 'Docker',
				podman: 'Podman',
				direct: 'Directly',
				none: 'none',
				gpu: (name: string) => `GPU · ${name}`,
				cpuOnly: 'CPU only',
				cores: (n: number) => `${n} cores`,
				// GiB: saved-workers.ts converts by 1024³, the unit the worker's boot log uses.
				gb: (n: number) => `${n} GiB`
			},
			jobs: {
				title: 'Last 10 jobs',
				none: 'No jobs yet.',
				// R5-104: today's rows sit under one header, with the clock in place of the day.
				today: 'Today',
				// admin.js:691: the job's name, its model, its Whisper reader, when it was queued.
				line: (job: string, model: string | null, asr: string | null, when: string) =>
					[job, model, asr && `Whisper ${asr}`, when].filter(Boolean).join(' · ')
			},
			result: { ready: 'Ready', failed: 'Failed', retried: 'Retried' },
			toast: {
				takes: (w: string, job: string) => `${w} takes ${job} jobs`,
				noLonger: (w: string, job: string) => `${w} no longer takes ${job} jobs`,
				finishesFirst: ' · its current song finishes first',
				resetAll: (w: string) => `${w} uses the default profile again`,
				renamed: (n: string) => `Renamed to ${n}`,
				forgotten: (w: string) => `${w} forgotten`,
				failed: "Couldn't save · Try again",
				saved: (w: string, m: string) => `Saved · ${w} can load ${m}`,
				savedPlain: 'Saved',
				reset: (v: string) => `Back to the default: ${v}`,
				atOnce: 'Saved · applies between songs',
				// §5: the worker's own error line is the card's ErrorLine, under it (#4868).
				loadFailed: (w: string, m: string) => `${w} couldn't load ${m}`,
				wentOffline: (w: string) => `${w} went offline`,
				notHere: (m: string) => `${m} isn't on this worker`
			},
			lastOff: {
				title: 'No worker will be able to make new songs',
				body: (w: string, does: string) => `${w} is the last online worker that ${does}.`,
				yes: 'Turn it off'
			},
			forgetConfirm: {
				title: (w: string) => `Forget ${w}?`,
				body: 'Its settings are deleted; if it reconnects, it starts on the default profile.',
				yes: 'Forget it'
			},
			renameSheet: {
				title: (w: string) => `Rename ${w}`,
				label: 'Name',
				help: (id: string) => ['The id ', id, ' stays.'],
				save: 'Save'
			}
		},
		// A-08 §8: the job cards (A-09 shares them).
		jobs: {
			// A-23 §8 `admin.jobs.name`: each job type's name in the metrics and the song log.
			name: {
				fetch: 'Download',
				stems: 'Split the voice',
				align: 'Time the lyrics',
				'stems-upgrade': 'Better stems',
				'stems-remake': 'Re-make sound',
				'align-remake': 'Re-make lyrics',
				shift: 'Make a key'
			},
			card: { fetch: 'Download', stems: 'Split the voice (stems)', align: 'Time the lyrics' },
			// R5-100: a worker's job switch in its card's header, named by these.
			let: {
				fetch: 'Let this worker download songs',
				stems: 'Let this worker split stems',
				align: 'Let this worker time lyrics'
			},
			noun: { fetch: 'download', stems: 'stems', align: 'lyrics' },
			source: {
				label: 'Audio source',
				// A-08's and A-09's helper, a link to A-15 (admin.js `jobCards`).
				link: 'Change on Sources',
				value: 'YouTube (yt-dlp)'
			},
			atOnce: { fetch: 'Downloads at once', stems: 'Songs split at once' },
			quality: {
				label: 'Quality vs speed',
				faster: 'Faster',
				balanced: 'Balanced',
				better: 'Better',
				custom: 'Custom',
				output: (step: string, model: string) => `${step} · ${model}`
			},
			stemModel: { label: 'Stem model' },
			device: {
				label: 'Device',
				// §4 "Set by `ENCORE_DEVICE`": the page draws the env name in mono after this.
				help: 'Set by',
				picked: 'Picked by the worker',
				gpu: (name: string) => `GPU (${name})`,
				cpu: (n: number) => `CPU, ${n} cores`
			},
			sync: { label: 'Lyric timing', word: 'Word by word', line: 'Line by line' },
			aligner: { label: 'Timer (aligner) model' },
			asr: { label: 'Lyrics reader (Whisper)' },
			// R5-103: the normal case has no label; only the worker's own setting says so (A-08 §8). A pick equal to
			// the main settings' is still kept as this worker's own (#3703), so Reset still has something to undo.
			line: { changed: 'Changed from default', reset: 'Reset' },
			notOnWorker: 'Not on this worker',
			missing: 'Not on this worker. Pick one it has.',
			slowCpu: 'Slow on CPU',
			asrQuality: 'Lyrics reader quality',
			resetDefault: 'Reset to the default',
			memWarn: (need: number, have: number) => `Needs about ${need} GiB; this GPU has ${have} GiB`,
			memWarnBody: 'It may run out of memory and fail its songs.',
			useAnyway: 'Use it anyway'
		},
		// A-05 §8. The {code} and {b} parts are split out, so the page sets them in <code> and <b>.
		keyHelp: {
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
		},
		// A-04 §8
		signIn: {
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
		}
	}
} as const);
