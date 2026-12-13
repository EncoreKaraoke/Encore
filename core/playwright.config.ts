// Playwright config for the `playwright/` suite, which replaces the hand-rolled tests/e2e tree.
//
// FOUR PROJECTS, because the old tree had four KINDS of artifact all implemented as the same thing — a .mjs
// script with process.exit(2) conventions:
//   gate   must fail a build. `bun run gate:measured` is the last leg of `bun run gates`.
//   flow   long multi-client scenarios: a whole party, playback, the lobby, the fuzzer.
//   probe  one subject each, run when somebody wants the answer.
//   shot   produces artifacts. CANNOT fail a build, so it is excluded from every gate.
import { defineConfig, devices } from '@playwright/test';
import { resolveChromium, BASE_LAUNCH_ARGS } from './tests/playwright/world/chromium';
import { TV_DPR, TV_VIEWPORT } from './tests/playwright/world/tv';

// The parity prototypes' port: picked once in the runner, inherited by its workers. Random, not fixed, so two
// runs on one host don't collide; 20000-29999 stays below the kernel's ephemeral range (32768+).
process.env.ENCORE_PARITY_PORT ??= String(20_000 + Math.floor(Math.random() * 10_000));
const PARITY_ORIGIN = `http://127.0.0.1:${process.env.ENCORE_PARITY_PORT}`;
// The probe specs that took longest on main's first 6-shard run (6f16935f4): wont-play 7.7 min of test time, the rest
// 1.7-3 min each, all in shards 4/6 and 6/6. The last five kept 7-shard run 48110199254's 4/7 at 23 min (~9 min of tests).
// retained-nodes (#5290) sings 11 rounds of two 8 s songs: ~4-5 min locally.
const SLOW_PROBES =
	/\/(wont-play|p21-missed-window|p6-lyrics|p3-key-shift|p2-guiding-track|host-take-become|keep-me|p21-no-dead-ends|p10-tv-reload|p10-tv-copy|retained-nodes)\.spec\.ts$/;
// core-component's CI shards 1-3, grouped by spec time (#4075; 5-run means, ~1,616 s in all). `--shard` splits by test
// count in file order, which put gallery (~371 s) and c9 (~215 s) in one 16-min shard. Shard 4 runs every spec not
// named here, so a new spec still runs. shortcut: the groups are hand-balanced; re-measure if a shard passes ~10 min.
const COMPONENT_SHARDS = [
	/\/(gallery|c1c)\.spec\.ts$/,
	/\/(c9|c09|c1|s04)\.spec\.ts$/,
	/\/(c1f|c22|c25|c1b|c14|motion|admin-charts|tv-notices)\.spec\.ts$/
];
// Shard 5 (#4045): the specs that open real app routes, so server code, on the gallery's `vite dev`. CI runs it on
// every component PR; shards 1-4, which load gallery frames only, skip a server-only PR. A new spec that opens an app
// route belongs here.
const COMPONENT_APP_ROUTES = /\/(g03|g04|g24-sheet|g24-singer-reach|s02|s03|s07|s08|s09)\.spec\.ts$/;
const componentShard = Number(process.env.COMPONENT_SHARD);

export default defineConfig({
	testDir: './tests/playwright/specs',
	// A spec boots its own core (migrations + boot passes + an ffmpeg probe per library file), so the ceiling
	// is per-test-generous rather than per-action-generous.
	timeout: 120_000,
	expect: { timeout: 15_000 },
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	// Each worker holds a core, a Chromium and up to four pages. Four is the ceiling this box absorbs without
	// the ffmpeg probes contending.
	workers: process.env.CI ? 2 : 4,
	// The parity reporter writes parity-report/ only when the run includes the `parity` project (QA-07).
	reporter: [
		['list'],
		...(process.env.CI ? [['html', { open: 'never' }] as const] : []),
		// The JSON report scripts/screen-coverage.mjs reads (QA-17), only when a run names its file.
		...(process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ? [['json'] as const] : []),
		['./tests/parity/report/reporter.ts']
	],
	outputDir: './tests/playwright/.artifacts',

	use: {
		...devices['Desktop Chrome'],
		// Launched, never attached. PW_CHROMIUM wins; otherwise the newest cached build is used, because
		// Playwright resolves by exact version and fails on a digit mismatch even with a usable Chromium
		// present. `undefined` hands resolution back to Playwright and its own install remedy.
		// A per-file override must repeat `executablePath: resolveChromium()` and spread `BASE_LAUNCH_ARGS`:
		// Playwright REPLACES this object rather than merging it, so a spec setting its own loses
		// `executablePath` and fails as if the browser were not installed.
		launchOptions: { executablePath: resolveChromium(), args: BASE_LAUNCH_ARGS },
		// NO --autoplay-policy. A television grants no gesture, so proving playback with the policy relaxed
		// proves it in an environment the product never ships into. See docs/E2E.md#autoplay.
		trace: 'retain-on-failure',
		video: 'off',
		screenshot: 'only-on-failure'
	},

	projects: [
		{
			name: 'gate',
			testDir: './tests/playwright/specs/gate',
			// Measures what a real layout engine resolved, at a fixed 1080p — its claims are in CSS pixels.
			use: { viewport: { width: 1920, height: 1080 } },
			testIgnore: /measured-speed-.*\.spec\.ts/,
			timeout: 180_000
		},
		{
			// The speed budget's claims (CLAIM 9-14), part of `gate:measured`. They time things, so they run ALONE:
			// one worker, after `gate` is done, rather than racing the gate's own four workers for the CPU.
			name: 'gate-speed',
			testDir: './tests/playwright/specs/gate',
			testMatch: /measured-speed-.*\.spec\.ts/,
			dependencies: ['gate'],
			workers: 1,
			timeout: 300_000
		},
		{ name: 'flow', testDir: './tests/playwright/specs/flow', timeout: 240_000 },
		{
			name: 'probe',
			testDir: './tests/playwright/specs/probe',
			// probes.yml runs the slowest probe specs as a job of their own, so its shards stay under ~20 min (Playwright
			// shards by test count, not time): PROBE_SLOW=skip leaves them out, PROBE_SLOW=only runs just them. Unset
			// (locally, nightly) the project runs every probe.
			...(process.env.PROBE_SLOW === 'skip' ? { testIgnore: SLOW_PROBES } : {}),
			...(process.env.PROBE_SLOW === 'only' ? { testMatch: SLOW_PROBES } : {})
		},
		// Local tools that measure rather than assert, such as the heap diff (#5599); no CI job names it.
		{ name: 'heap', testDir: './tests/playwright/tools' },
		// The /components/enc gallery under quality(page) and axe-core (05 §4.2, QA-08, QA-09). One worker: each spec
		// boots a `vite dev`, and two at once race on the shared .svelte-kit output.
		// COMPONENT_SHARD (1-5) picks one CI shard's specs; unset (locally, nightly) runs them all.
		{
			name: 'component',
			testDir: './tests/component',
			workers: 1,
			...(componentShard === 5
				? { testMatch: COMPONENT_APP_ROUTES }
				: componentShard === 4
					? { testIgnore: [...COMPONENT_SHARDS, COMPONENT_APP_ROUTES] }
					: componentShard
						? { testMatch: COMPONENT_SHARDS[componentShard - 1] }
						: {})
		},
		{
			name: 'shot',
			testDir: './tests/playwright/specs/shot',
			// DPR 1: these frames get read back by a human or an agent, and anything over 2000px on an axis is
			// unreadable in that pipeline. Retries would also silently overwrite a frame under review.
			use: { deviceScaleFactor: 1 },
			retries: 0
		},
		{
			// The TV's screens and their fit, budget and paint guards (ENC-TVP-001, SHARED TVS-35): the set's viewport at
			// DPR 2, reduced motion for fit runs. A screen spec runs its states over `tvMatrix()` (world/tv.ts).
			name: 'tv',
			testDir: './tests/playwright/specs/tv',
			use: { viewport: TV_VIEWPORT, deviceScaleFactor: TV_DPR, contextOptions: { reducedMotion: 'reduce' } }
		},
		{
			// The TV's throttled traces (TVS-38, TVS-38a), each at both rates (TVS-35a). One worker: they time things.
			name: 'tv-perf',
			testDir: './tests/playwright/specs/tv-perf',
			testMatch: /.*\.perf\.ts/,
			// No DOM snapshots or screenshots in the failure trace (#3923): the snapshotter runs on the page's main thread,
			// under the throttle these specs time, as a ~280 ms task at 6×. The trace keeps its actions and console.
			use: {
				viewport: TV_VIEWPORT,
				deviceScaleFactor: TV_DPR,
				trace: { mode: 'retain-on-failure', snapshots: false, screenshots: false }
			},
			workers: 1,
			retries: 0,
			timeout: 300_000
		},
		{
			// Prototype-vs-app parity (QA-01..07). Visual mode needs DPR 1 and no mid-animation frames (QA-04).
			name: 'parity',
			testDir: './tests/parity',
			// `reducedMotion` is honoured only under contextOptions; as a bare `use` key it is silently ignored.
			// Grayscale text on both sides: Chromium draws the app's text with LCD (subpixel) antialiasing and the
			// prototype's in grayscale, the same glyphs in the same box differing at every edge (#2499).
			use: {
				deviceScaleFactor: 1,
				contextOptions: { reducedMotion: 'reduce' },
				launchOptions: { executablePath: resolveChromium(), args: [...BASE_LAUNCH_ARGS, '--disable-lcd-text'] }
			},
			// Expected images are the prototype's, written each run, so they live with the artifacts, never in git.
			snapshotPathTemplate: './tests/playwright/.artifacts/parity-snapshots/{arg}{ext}'
		}
	],

	// The pinned prototypes, loopback only (QA-02). A static Bun server, so it costs every run a few ms.
	webServer: {
		command: 'bun tests/parity/serve.ts',
		url: `${PARITY_ORIGIN}/SOURCE`,
		reuseExistingServer: false,
		stdout: 'ignore'
	},

	// Reported once, at the top, instead of once per spec. Unconditional, so knip sees the same graph built or
	// not; the file itself checks for the build.
	globalSetup: './tests/playwright/world/require-build.ts'
});
