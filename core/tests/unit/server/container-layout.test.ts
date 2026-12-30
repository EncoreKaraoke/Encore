// The runtime image (docker/core.Dockerfile) runs server.ts from source with no tsconfig and no
// .svelte-kit, and installs deps with only the files it COPYs. Two ways that silently broke the README
// quick start (BE-01, BE-02) are pinned here, because no other test boots the container's layout.
import { test, expect } from 'bun:test';
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const CORE = resolve(import.meta.dir, '../../..');
const transpiler = new Bun.Transpiler({ loader: 'ts' });

function resolveLocal(from: string, spec: string): string | null {
	const base = resolve(dirname(from), spec);
	for (const p of [base, `${base}.ts`, join(base, 'index.ts'), base.replace(/\.js$/, '.ts')]) {
		if (p.endsWith('.ts') && existsSync(p)) return p;
	}
	return null;
}

test('nothing server.ts loads at runtime imports a SvelteKit alias ($lib, $app, $env)', () => {
	const offenders: string[] = [];
	const seen = new Set<string>();
	const todo = [join(CORE, 'server.ts')];
	while (todo.length) {
		const file = todo.pop()!;
		if (seen.has(file)) continue;
		seen.add(file);
		// scanImports drops type-only imports, which are erased and so cannot fail at runtime.
		for (const { path } of transpiler.scanImports(readFileSync(file, 'utf8'))) {
			if (path.startsWith('$')) offenders.push(`${file.slice(CORE.length + 1)} -> ${path}`);
			else if (path.startsWith('.')) {
				const next = resolveLocal(file, path);
				if (next) todo.push(next);
			}
		}
	}
	expect(seen.size).toBeGreaterThan(20); // the walk really followed the graph
	expect(offenders).toEqual([]);
});

test('#4551 the worker image is named by its torch build, so a CPU/CUDA switch builds the other one', () => {
	type Compose = { services: Record<string, { image?: string; build?: { args?: Record<string, string> } }> };
	const read = (file: string) => Bun.YAML.parse(readFileSync(join(CORE, `../docker/${file}`), 'utf8')) as Compose;
	for (const [file, extra] of [
		['compose.yaml', '${ENCORE_TORCH_EXTRA:-cpu}'],
		['compose.cuda.yaml', '${ENCORE_TORCH_EXTRA:-cu128}'],
		['compose.intel.yaml', 'xpu']
	] as const) {
		const worker = read(file).services.worker!;
		expect([worker.image, worker.build?.args?.TORCH_EXTRA]).toEqual([`encore-worker:${extra}`, extra]);
	}
});

test('compose hands ENCORE_WORKER_TOKEN to both core and the worker', () => {
	// compose's docker/.env only feeds `${}` substitution: a key a service does not list never reaches it.
	const compose = Bun.YAML.parse(readFileSync(join(CORE, '../docker/compose.yaml'), 'utf8')) as {
		services: Record<string, { environment: string[] }>;
	};
	for (const service of ['core', 'worker']) {
		expect(compose.services[service]!.environment).toContain('ENCORE_WORKER_TOKEN=${ENCORE_WORKER_TOKEN:-}');
	}
});

test('the worker service has exactly ONE group_add block, carrying core gid 1000', () => {
	// Read as TEXT: two PRs each adding a block merge silently into a duplicate key, and a YAML parser that keeps
	// the last one would hide it (#1207, #1202).
	const text = readFileSync(join(CORE, '../docker/compose.yaml'), 'utf8');
	const worker = text.slice(text.indexOf('\n  worker:\n') + 1);
	const end = worker.slice(1).search(/\n(?: {2}\S|\S)/);
	const block = end < 0 ? worker : worker.slice(0, end + 1);
	expect(block.match(/^ {4}group_add:/gm)).toHaveLength(1);
	const compose = Bun.YAML.parse(text) as { services: Record<string, { group_add?: string[] }> };
	expect(compose.services.worker!.group_add).toContain('1000');
});

test('core and the worker share the token file on worker-auth, which the worker reads through bun group', () => {
	const compose = Bun.YAML.parse(readFileSync(join(CORE, '../docker/compose.yaml'), 'utf8')) as {
		services: Record<string, { environment: string[]; volumes: string[]; group_add?: string[] }>;
		volumes: Record<string, unknown>;
	};
	const dockerfile = readFileSync(join(CORE, '../docker/core.Dockerfile'), 'utf8');
	const file = 'ENCORE_WORKER_TOKEN_FILE=/app/auth/worker-token';
	expect(compose.services.core!.environment).toContain(file);
	expect(compose.services.worker!.environment).toContain(file);
	expect(compose.services.core!.volumes).toContain('worker-auth:/app/auth');
	expect(compose.services.worker!.volumes).toContain('worker-auth:/app/auth:ro');
	expect('worker-auth' in compose.volumes).toBe(true);
	// The oven/bun image's `bun` user is uid and gid 1000; the token file is 0640 bun:bun.
	expect(dockerfile).toMatch(/^FROM oven\/bun:[^\n]* AS runtime$/m);
	expect(dockerfile).toContain('USER bun');
	expect(compose.services.worker!.group_add).toEqual(['1000']); // one block: see the test above
	// The image build checks the base's numbering, so a renumbered `bun` fails there rather than as a worker 401.
	expect(dockerfile).toContain('RUN test "$(id -u bun):$(id -g bun)" = "1000:1000"');
	// Seeded from the image: a fresh named volume is owned by bun, not root, or core cannot write the token.
	// 0750 so the worker (group bun) can enter and nobody else can.
	expect(dockerfile).toContain(
		'mkdir -p /app/data /app/media /app/auth && chown -R bun:bun /app && chmod 750 /app/auth'
	);
	// Nothing serves /app/auth: it is outside MEDIA_DIR.
	expect(compose.services.core!.environment).toContain('MEDIA_DIR=/app/media');
});

test('#6104 the lists service: compose network only, its token shared with core read-only, its keys its own', () => {
	const compose = Bun.YAML.parse(readFileSync(join(CORE, '../docker/compose.yaml'), 'utf8')) as {
		services: Record<string, { environment: string[]; volumes: string[]; ports?: string[]; command?: string[] }>;
		volumes: Record<string, unknown>;
	};
	const dockerfile = readFileSync(join(CORE, '../docker/core.Dockerfile'), 'utf8');
	const { core, lists, worker } = compose.services;
	expect(lists!.ports).toBeUndefined(); // reachable as http://lists:3100 from core, from nowhere else
	expect(lists!.command).toEqual(['bun', '/lists/src/server.ts']);
	expect(core!.environment).toContain('ENCORE_LISTS_URL=http://lists:3100');
	for (const s of [core!, lists!]) expect(s.environment).toContain('ENCORE_LISTS_TOKEN=${ENCORE_LISTS_TOKEN:-}');
	// The file the service makes (data/../auth/lists-token) is the one core reads, through a read-only mount.
	expect(lists!.environment).toContain('ENCORE_LISTS_DATA=/app/lists/data');
	expect(core!.environment).toContain('ENCORE_LISTS_TOKEN_FILE=/app/lists/auth/lists-token');
	expect(lists!.volumes).toEqual(['lists-state:/app/lists']);
	expect(core!.volumes).toContain('lists-state:/app/lists:ro');
	expect(worker!.volumes.some((v) => v.startsWith('lists-state'))).toBe(false);
	expect('lists-state' in compose.volumes).toBe(true);
	expect(dockerfile).toContain('RUN mkdir -p /app/lists && chown bun:bun /app/lists && chmod 700 /app/lists');
	// Provider keys reach the service and never core.
	for (const key of LISTS_KEY_ENV) {
		expect(lists!.environment).toContain(key);
		expect(core!.environment.some((e) => e.split('=')[0] === key)).toBe(false);
	}
});

// Read by the code but owned by the image or compose itself: in-container paths, binaries and internals.
// Forwarding a docker/.env value for these would point the container at a HOST path (dev.sh rewrites them
// for the native run). Every other setting a service reads must be in its `environment:` list.
const CONTAINER_OWNED: Record<'core' | 'worker' | 'lists', string[]> = {
	lists: [
		'ENCORE_LISTS_TOKEN_FILE', // its default, beside ENCORE_LISTS_DATA, is the file core is pointed at
		'ENCORE_ALLOWED_HOSTS', // its only caller is core, as `lists`, a name it always answers to
		'ENCORE_VERSION' // stamped by the image from its build arg
	],
	core: [
		'HOST',
		'DATA_DIR',
		'FFMPEG_BIN',
		'ENCORE_MIGRATIONS_DIR',
		'ENCORE_DEV_HARNESS',
		'ENCORE_FIXTURES', // the dev fixture door (D-32): never compiled into the image, so never forwarded
		'ENCORE_FIXTURE_JOBS', // the same door's job log (fixture-metrics.ts): never compiled into the image either
		'ENCORE_UNSERVABLE_TTL_MS', // a probe's knob (worker-dispatch.ts): it shortens the TTL so ui:review can film what follows
		'ENCORE_TEST_INTERFACES', // a probe's knob (public-origin.ts): a fake interface list for a core with no LAN
		'ENCORE_AWAY_AFTER_MS', // a probe's knob (presence.ts): shortens D-20's 60 s so p8 sees a phone go away
		'ENCORE_HOST_INVITE_MS', // a probe's knob, fixtures only (rooms/invite-repository.ts): C-25's AT-07 invite in seconds
		'ENCORE_FIXTURES', // dev only (fixture-db.ts): the box must never turn fixtures on
		'NODE_ENV', // db:reset's refusal (reset.ts), a dev command the box never runs
		'ENCORE_IMAGE', // set by the image itself: db:reset refuses inside it (reset.ts)
		'ENCORE_VERSION' // stamped by the image from its build arg (release-version.ts, #4134)
	],
	worker: [
		'ENCORE_MEDIA_DIR',
		'ENCORE_DBOS_DB',
		'ENCORE_ZOO_MODEL_DIR',
		'ENCORE_FFMPEG_BIN',
		'ENCORE_YTDLP_BIN',
		'ENCORE_MLX_BIN',
		'ENCORE_WORKER_VERSION',
		'ENCORE_VERSION', // stamped by the image from its build arg (config.py `release_version`, #4134)
		'HOME', // the zoo dir's fallback base, set by the image
		'XDG_CACHE_HOME',
		'XDG_CONFIG_HOME', // yt-dlp config lookup; the image uses /etc/yt-dlp.conf
		'USE_HUB_KERNELS' // forced to 0 by the worker itself before transformers loads (__init__.py), not a knob
	]
};

// Read from the env by Bun.S3Client itself, not by our code: object-store.ts passes only bucket, endpoint and
// region, and Bun falls back to these (bun-types/s3.d.ts "Defaults to ...").
const BUN_S3_ENV = ['ACCESS_KEY_ID', 'SECRET_ACCESS_KEY', 'SESSION_TOKEN', 'REGION', 'ENDPOINT'].flatMap((k) => [
	`S3_${k}`,
	`AWS_${k}`
]);

// The worker's bucket keys (artifacts/object.py reads S3_* from an env mapping, which the scan cannot see) and
// boto3's own fallback chain, read by boto3 itself.
const WORKER_S3_ENV = ['ACCESS_KEY_ID', 'SECRET_ACCESS_KEY', 'SESSION_TOKEN'].flatMap((k) => [`S3_${k}`, `AWS_${k}`]);

// Read by huggingface_hub itself when the worker loads a gated model (the pyannote diarizer, #4253).
const WORKER_HF_ENV = ['HF_TOKEN'];

// Read by the JS runtime itself: `TZ` sets the zone every local `Date` is in, which night phases switch on (D-22).
const RUNTIME_ENV = ['TZ'];

// The provider keys the lists service reads, off each adapter's own `auth.env` (host.ts reads them by name).
const LISTS_SRC = join(CORE, '../lists/src');
const LISTS_KEY_ENV: string[] = [];
for (const file of new Bun.Glob('*.ts').scanSync(join(LISTS_SRC, 'providers'))) {
	const m = (await import(join(LISTS_SRC, 'providers', file))) as {
		provider?: { info: { auth: { env: readonly string[] } } };
	};
	LISTS_KEY_ENV.push(...(m.provider?.info.auth.env ?? []));
}

// What the scans see. Core: `env.X` / `env?.X`, `env['X']` / env[`X`], `dirFromEnv('X')` and
// `const { X, Y } = process.env`. Worker: every quoted NAME in host/config.py (the one place it parses the env),
// `os.environ.get("X")` / `os.environ["X"]` / `os.getenv("X")` anywhere, and any quoted `ENCORE_*` key.
// shortcut: a key built at runtime (env[name] outside dirFromEnv) or an env bag renamed before it is read is
// invisible to both; widen the regex when such a read lands. `import.meta.env.DEV` is Vite's build-time flag, not the
// container's environment, so it is not a read.
const CORE_READ =
	/(?<!meta\.)\benv\??\.([A-Z][A-Z0-9_]+)|\benv(?:\?\.)?\[\s*['"`]([A-Z][A-Z0-9_]+)|dirFromEnv\(\s*['"`]([A-Z][A-Z0-9_]+)|\{([^}]*)\}\s*=\s*(?:process\.)?env\b/g;
const WORKER_CONFIG_READ = /["']([A-Z][A-Z0-9_]+)["']/g;
const WORKER_READ = /os\.(?:environ\.get\(|environ\[|getenv\()\s*["']([A-Z][A-Z0-9_]+)|["'](ENCORE_[A-Z0-9_]+)["']/g;

function envReads(root: string, patterns: string[], re: RegExp): Set<string> {
	const names = new Set<string>();
	for (const pattern of patterns) {
		for (const file of new Bun.Glob(pattern).scanSync(root)) {
			if (file.includes('.test.')) continue;
			for (const m of readFileSync(join(root, file), 'utf8').matchAll(re)) {
				// A destructuring match carries the whole `{ ... }` body: take each upper-case binding in it.
				for (const name of m
					.slice(1)
					.find(Boolean)!
					.match(/\b[A-Z][A-Z0-9_]+\b/g) ?? [])
					names.add(name);
			}
		}
	}
	return names;
}

test('compose forwards every setting each service reads from docker/.env', () => {
	const compose = Bun.YAML.parse(readFileSync(join(CORE, '../docker/compose.yaml'), 'utf8')) as {
		services: Record<string, { environment: string[] }>;
	};
	const coreReads = envReads(CORE, ['server.ts', 'src/**/*.ts', 'src/**/*.js', 'src/**/*.svelte'], CORE_READ);
	for (const name of [...BUN_S3_ENV, ...RUNTIME_ENV]) coreReads.add(name);
	const worker = join(CORE, '../worker');
	const workerReads = envReads(worker, ['encore_worker/**/*.py'], WORKER_READ);
	for (const name of envReads(worker, ['encore_worker/host/config.py'], WORKER_CONFIG_READ)) workerReads.add(name);
	for (const name of [...WORKER_S3_ENV, ...WORKER_HF_ENV]) workerReads.add(name);
	const listsReads = envReads(LISTS_SRC, ['**/*.ts'], CORE_READ);
	for (const name of LISTS_KEY_ENV) listsReads.add(name);
	expect(coreReads).toContain('ENCORE_MEDIA_MAX_GB'); // the scans really found the reads
	expect(workerReads).toContain('ENCORE_LRCLIB_URL');
	expect(listsReads).toContain('ENCORE_LISTS_DATA');
	expect(LISTS_KEY_ENV).toContain('LASTFM_API_KEY');
	for (const [service, reads] of [
		['core', coreReads],
		['worker', workerReads],
		['lists', listsReads]
	] as const) {
		const forwarded = compose.services[service]!.environment.map((e) => e.split('=')[0]!);
		const missing = [...reads].filter((n) => !forwarded.includes(n) && !CONTAINER_OWNED[service].includes(n));
		// The reverse: a name the service never reads is a dead knob, or a secret handed to the wrong service.
		const unread = forwarded.filter((n) => !reads.has(n));
		expect({ service, missing, unread }).toEqual({ service, missing: [], unread: [] });
	}
	// The Dockerfile's default, not a pin: an `object` store set in docker/.env must reach core.
	expect(compose.services.core!.environment).toContain('MEDIA_STORE=${MEDIA_STORE:-local}');
});

test('ENCORE_BIND picks the published address, every interface by default, and docker/.env documents it (#1072)', () => {
	const compose = Bun.YAML.parse(readFileSync(join(CORE, '../docker/compose.yaml'), 'utf8')) as {
		services: Record<string, { ports?: string[] }>;
	};
	// HTTP, and LAN discovery's UDP port (#1691) on the same address: both follow ENCORE_BIND.
	expect(compose.services.core!.ports).toEqual([
		'${ENCORE_BIND:-0.0.0.0}:3000:3000',
		'${ENCORE_BIND:-0.0.0.0}:${ENCORE_DISCOVERY_PORT:-7368}:${ENCORE_DISCOVERY_PORT:-7368}/udp'
	]);
	// No other service publishes anything: the worker and MinIO stay on the compose network.
	const published = Object.entries(compose.services).filter(([name, s]) => name !== 'core' && s.ports?.length);
	expect(published).toEqual([]);
	expect(readFileSync(join(CORE, '../docker/.env.example'), 'utf8')).toContain('# ENCORE_BIND=127.0.0.1');
});

test('VOLUME is declared after the chown, so the volumes start owned by the app user', () => {
	// Docker discards changes a later RUN makes to a path already declared a VOLUME.
	const dockerfile = readFileSync(join(CORE, '../docker/core.Dockerfile'), 'utf8');
	expect(dockerfile.indexOf('VOLUME [')).toBeGreaterThan(dockerfile.indexOf('chown -R bun:bun /app'));
});

test('dev.sh prepares the same two bind folders compose mounts, for the uid core runs as (#1438)', () => {
	const compose = Bun.YAML.parse(readFileSync(join(CORE, '../docker/compose.yaml'), 'utf8')) as {
		services: Record<string, { volumes: string[] }>;
	};
	const devSh = readFileSync(join(CORE, '../dev.sh'), 'utf8');
	expect(compose.services.core!.volumes).toContain('${ENCORE_DATA_VOLUME:-${ENCORE_HOME:-../.encore}/data}:/app/data');
	const media = '${ENCORE_MEDIA_VOLUME:-${ENCORE_HOME:-../.encore}/media}:/app/media';
	expect(compose.services.core!.volumes).toContain(media);
	expect(compose.services.worker!.volumes).toContain(media);
	expect(devSh).toContain(
		'"$(bind_path ENCORE_DATA_VOLUME "$STATE_DATA")" "$(bind_path ENCORE_MEDIA_VOLUME "$STATE_MEDIA")"'
	);
	expect(devSh).toContain('STATE_DATA="$ENCORE_HOME/data" STATE_MEDIA="$ENCORE_HOME/media"');
	// The uid the Dockerfile's build check pins (the test above), so the two cannot drift apart.
	// The test hook only ever replaces it in a test's own environment; unset, it is the Dockerfile's 1000.
	expect(devSh).toContain('core_id="${ENCORE_TEST_CORE_UID:-1000}"');
});

// dev.sh prepares the folders on Linux only: Docker Desktop's file sharing on a Mac ignores host ownership.
const onLinux = test.skipIf(process.platform !== 'linux');

onLinux('dev.sh compose up makes both folders, and starts only when uid 1000 can write them', () => {
	// Real path: dev.sh prints the folders with symlinks resolved.
	const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'encore-devsh-')));
	try {
		mkdirSync(join(tmp, 'docker'));
		copyFileSync(join(CORE, '../dev.sh'), join(tmp, 'dev.sh'));
		copyFileSync(join(CORE, '../docker/compose.yaml'), join(tmp, 'docker/compose.yaml'));
		// A stand-in docker: prints what dev.sh would run and starts nothing.
		mkdirSync(join(tmp, 'bin'));
		writeFileSync(join(tmp, 'bin/docker'), '#!/usr/bin/env bash\necho "RAN docker $*"\n', { mode: 0o755 });
		const run = (...args: string[]) => {
			const r = Bun.spawnSync(['bash', join(tmp, 'dev.sh'), 'compose', ...args], {
				cwd: tmp,
				env: { PATH: `${join(tmp, 'bin')}:${process.env.PATH}`, HOME: process.env.HOME, ENCORE_TORCH_EXTRA: 'cpu' }
			});
			return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
		};

		const down = run('down');
		expect(down.code).toBe(0);
		expect(existsSync(join(tmp, '.encore'))).toBe(false); // only a command that starts a container prepares

		const up = run('up', '-d');
		expect(existsSync(join(tmp, '.encore/data'))).toBe(true);
		expect(existsSync(join(tmp, '.encore/media'))).toBe(true);
		expect(existsSync(join(tmp, 'data'))).toBe(false);
		expect(existsSync(join(tmp, 'media'))).toBe(false);
		// Root and uid 1000 fix the folders themselves, and so does a member of group 1000; anyone else is told how.
		const groups = Bun.spawnSync(['id', '-G']).stdout.toString().trim().split(/\s+/);
		const canFix = process.getuid!() === 0 || process.getuid!() === 1000 || groups.includes('1000');
		if (canFix) {
			expect(up.code).toBe(0);
			expect(up.out).toContain('RAN docker compose');
		} else {
			expect(up.code).toBe(1);
			expect(up.out).not.toContain('RAN docker');
			expect(up.err).toContain(
				`sudo mkdir -p ${join(tmp, '.encore/data')} ${join(tmp, '.encore/media')} && sudo chown -R 1000:1000`
			);
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

onLinux('a second compose up starts over the 0644 database the first boot left, and a read-only one is refused', () => {
	// ENCORE_TEST_CORE_UID makes this test's own uid stand in for core's 1000, so each case runs the full check.
	const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'encore-devsh-')));
	try {
		mkdirSync(join(tmp, 'docker'));
		copyFileSync(join(CORE, '../dev.sh'), join(tmp, 'dev.sh'));
		copyFileSync(join(CORE, '../docker/compose.yaml'), join(tmp, 'docker/compose.yaml'));
		mkdirSync(join(tmp, 'bin'));
		writeFileSync(join(tmp, 'bin/docker'), '#!/usr/bin/env bash\necho "RAN docker $*"\n', { mode: 0o755 });
		const up = (coreUid = process.getuid!()) => {
			const r = Bun.spawnSync(['bash', join(tmp, 'dev.sh'), 'compose', 'up', '-d'], {
				cwd: tmp,
				env: {
					PATH: `${join(tmp, 'bin')}:${process.env.PATH}`,
					HOME: process.env.HOME,
					ENCORE_TORCH_EXTRA: 'cpu',
					ENCORE_TEST_CORE_UID: String(coreUid)
				}
			});
			return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
		};

		expect(up()).toMatchObject({ code: 0, out: expect.stringContaining('RAN docker compose') }); // first boot
		// What the first boot leaves: the database and its WAL files, 0644, in 0755 folders.
		for (const f of ['encore.sqlite', 'encore.sqlite-wal', 'encore.sqlite-shm'])
			writeFileSync(join(tmp, '.encore/data', f), '', { mode: 0o644 });
		expect(up()).toMatchObject({ code: 0, out: expect.stringContaining('RAN docker compose') }); // second boot

		// A database core cannot write, and dev.sh cannot fix, is still refused, and nothing starts. Core is a uid this
		// test neither is nor shares a group with: a member of core's group would legitimately chgrp and fix it (a CI
		// runner whose gid equals its uid does), and root only chowns, which leaves a 0444 file unwritable.
		chmodSync(join(tmp, '.encore/data', 'encore.sqlite'), 0o444);
		const refused = up(2_147_483_000);
		expect(refused.code).toBe(1);
		expect(refused.out).not.toContain('RAN docker');
		expect(refused.err).toContain(`cannot write ${join(tmp, '.encore/data')}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

onLinux('ENCORE_HOME and --home move the state; the default is .encore/ (#1787)', () => {
	const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'encore-devsh-')));
	try {
		mkdirSync(join(tmp, 'docker'));
		copyFileSync(join(CORE, '../dev.sh'), join(tmp, 'dev.sh'));
		copyFileSync(join(CORE, '../docker/compose.yaml'), join(tmp, 'docker/compose.yaml'));
		mkdirSync(join(tmp, 'bin'));
		// Prints the bind sources docker compose would get, and starts nothing.
		const fake =
			'#!/usr/bin/env bash\necho "RAN home=$ENCORE_HOME data=$ENCORE_DATA_VOLUME media=$ENCORE_MEDIA_VOLUME"\n';
		writeFileSync(join(tmp, 'bin/docker'), fake, { mode: 0o755 });
		const run = (args: string[], extra: Record<string, string> = {}) => {
			const r = Bun.spawnSync(['bash', join(tmp, 'dev.sh'), ...args], {
				cwd: tmp,
				env: {
					PATH: `${join(tmp, 'bin')}:${process.env.PATH}`,
					HOME: process.env.HOME,
					ENCORE_TORCH_EXTRA: 'cpu',
					ENCORE_TEST_CORE_UID: String(process.getuid!()),
					...extra
				}
			});
			return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
		};

		const viaEnv = run(['compose', 'up', '-d'], { ENCORE_HOME: join(tmp, 'elsewhere') });
		expect(viaEnv.out).toContain(`RAN home=${join(tmp, 'elsewhere')} data= media=`);
		expect(existsSync(join(tmp, 'elsewhere/data'))).toBe(true);
		const viaFlag = run(['--home', 'flagged', 'compose', 'up', '-d'], { ENCORE_HOME: join(tmp, 'elsewhere') });
		expect(viaFlag.out).toContain(`RAN home=${join(tmp, 'flagged')} data= media=`);
		expect(existsSync(join(tmp, '.encore'))).toBe(false);

		// A root data/ from before #1787 is neither used nor touched: the default is .encore/.
		mkdirSync(join(tmp, 'data'));
		writeFileSync(join(tmp, 'data/encore.sqlite'), 'db');
		const byDefault = run(['compose', 'up', '-d']);
		expect(byDefault.out).toContain(`RAN home=${join(tmp, '.encore')} data= media=`);
		expect(existsSync(join(tmp, '.encore/data'))).toBe(true);
		expect(readFileSync(join(tmp, 'data/encore.sqlite'), 'utf8')).toBe('db');
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
});

test('the image copies every patch file bun install needs, in both stages', () => {
	const pkg = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8'));
	const dockerfile = readFileSync(join(CORE, '../docker/core.Dockerfile'), 'utf8');
	const patchDirs = new Set(Object.values<string>(pkg.patchedDependencies ?? {}).map((p) => dirname(p)));
	expect(patchDirs.size).toBeGreaterThan(0);
	for (const dir of patchDirs) {
		expect(dockerfile).toContain(`COPY core/${dir} ./${dir}`);
		expect(dockerfile).toContain(`COPY --from=build /app/${dir} ./${dir}`);
	}
});
