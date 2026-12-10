// ADM-SH-18 to ADM-SH-21: the one admin store. Only applySnapshot and applyDeltas write the box's data, fed by the
// admin channel (/ws?role=admin, D-45) through PartyClient and the coalescer (ADMA-002); the client writes
// `connection` and `rev`. Components read it and never copy it into their own $state. docs/FRONTEND.md#admin-store
import { SvelteMap } from 'svelte/reactivity';
import type { AdminDelta, AdminSnapshot, JobType, NeedsYouItem, Worker } from '$lib/contract/state';
import type { AdminChannelStore } from '$lib/party/client';
import { patch, same } from '$lib/party/patch';
import type { Connection } from '$lib/party/store.svelte';
import { ConnectionBannerTimer, isTrouble, type BannerShow } from '$lib/party/connection-banner.svelte';
import { t } from '$lib/copy/en-admin';

export type TestStep = Extract<AdminDelta, { type: 'admin.test' }>['step'];

/** What a mutating control spreads on itself: `<Button {...adminStore.mutating()}>` (ADM-SH-21, C-BTN-02). */
export interface Mutating {
	disabled: boolean;
	disabledReason?: string;
}

type Patched = Omit<AdminSnapshot, 'workers' | 'queue' | 'needsYou' | 'tvExtras'>;

export class AdminStore implements AdminChannelStore {
	#connection = $state<Connection>('connecting');
	/** The last channel revision applied (01 §5.2). */
	rev = $state(0);
	/** False until the first snapshot lands. */
	ready = $state(false);
	/** True when a fixture (`?state=` / `?at=`, fixture builds only) fed it, not the channel: a page's own REST reads then
	 *  don't know its workers, and A-08 draws the fixture's settings instead. */
	fixture = $state(false);

	session = $state<AdminSnapshot['session'] | null>(null);
	box = $state<AdminSnapshot['box'] | null>(null);
	/** Keyed by id (AR-12); `workerOrder` is the server's order. */
	workers = new SvelteMap<string, Worker>();
	workerOrder = $state<string[]>([]);
	blocked = $state<JobType[]>([]);
	queue = $state<AdminSnapshot['queue']>({ running: [], waiting: [] });
	needsYou = $state<NeedsYouItem[]>([]);
	hidden = $state<AdminSnapshot['hidden']>([]);
	storage = $state<AdminSnapshot['storage'] | null>(null);
	failedToday = $state<AdminSnapshot['failedToday']>({ attempts: 0, newest: [] });
	openReports = $state(0);
	room = $state<AdminSnapshot['room']>(null);
	tvExtras = $state<AdminSnapshot['tvExtras']>({ defs: [], state: [], screens: [], connected: 0 });
	/** A running "Test this worker" (`admin.test`, D-15 B8): test id → each job's latest step. */
	tests = new SvelteMap<string, Partial<Record<JobType, TestStep>>>();

	workerList = $derived(this.workerOrder.flatMap((id) => this.workers.get(id) ?? []));

	/** Called once when the channel closes with 4401 (ADM-SH-13); the layout sends the admin to A-04. */
	onExpired: (() => void) | null = null;

	#banner = new ConnectionBannerTimer();

	get connection(): Connection {
		return this.#connection;
	}

	/** Written by PartyClient. Each write runs S-01's timer, so the banner needs no component effect. */
	set connection(c: Connection) {
		const was = this.#connection;
		this.#connection = c;
		this.#banner.set(isTrouble(c));
		if (c === 'expired' && was !== 'expired') this.onExpired?.();
	}

	/** ADM-SH-21: the banner's state, 3 s after the socket goes and for 2 s ("Connected again") after it's back. */
	get banner(): BannerShow {
		return this.#banner.showFor;
	}

	/** Mutations are off while the banner says so: the same 3 s, so a blip changes nothing on screen. */
	get offline(): boolean {
		return this.#banner.showFor === 'offline';
	}

	get expired(): boolean {
		return this.#connection === 'expired';
	}

	/** Why every mutating control is off right now (ADM-SH-21), or undefined when they are on. */
	get offReason(): string | undefined {
		return this.offline ? t.admin.conn.disabled : undefined;
	}

	/** The one way an admin control is disabled: offline wins; otherwise the control's own state and reason. */
	mutating(own: Partial<Mutating> = {}): Mutating {
		if (this.offline) return { disabled: true, disabledReason: t.admin.conn.disabled };
		return own.disabled ? { disabled: true, disabledReason: own.disabledReason } : { disabled: false };
	}

	applySnapshot(s: AdminSnapshot): void {
		this.#patchRest(s);
		const ids = new Set(s.workers.map((w) => w.id)); // eslint-disable-line svelte/prefer-svelte-reactivity -- local lookup
		for (const id of this.workers.keys()) if (!ids.has(id)) this.workers.delete(id);
		for (const w of s.workers) this.#upsertWorker(w);
		this.#set('workerOrder', [...ids]);
		this.#set('queue', s.queue);
		this.#set('needsYou', s.needsYou);
		this.#set('tvExtras', s.tvExtras);
		this.ready = true;
	}

	/** Applies one coalesced batch, in order. */
	applyDeltas(batch: readonly AdminDelta[]): void {
		for (const d of batch) this.#apply(d);
	}

	#apply(d: AdminDelta): void {
		switch (d.type) {
			case 'admin.worker':
				this.#upsertWorker(d.worker);
				if (!this.workerOrder.includes(d.worker.id)) this.workerOrder = [...this.workerOrder, d.worker.id];
				return;
			case 'admin.worker-remove':
				this.workers.delete(d.id);
				if (this.workerOrder.includes(d.id)) this.workerOrder = this.workerOrder.filter((id) => id !== d.id);
				return;
			case 'admin.queue':
				return this.#set('queue', d.queue);
			case 'admin.needs-you':
				return this.#set('needsYou', d.items);
			case 'admin.test':
				this.tests.set(d.testId, { ...this.tests.get(d.testId), [d.step.job]: d.step });
				return;
			case 'admin.tv-extras':
				return this.#set('tvExtras', { defs: d.defs, state: d.state, screens: d.screens, connected: d.connected });
			case 'admin.patch':
				return this.#patchRest(d.patch);
		}
	}

	#patchRest(p: Partial<Patched>): void {
		if (p.session) this.#set('session', p.session);
		if (p.box) this.#set('box', p.box);
		if (p.blocked) this.#set('blocked', p.blocked);
		if (p.hidden) this.#set('hidden', p.hidden);
		if (p.storage) this.#set('storage', p.storage);
		if (p.failedToday) this.#set('failedToday', p.failedToday);
		if (p.openReports !== undefined) this.#set('openReports', p.openReports);
		if (p.room !== undefined) this.#set('room', p.room);
	}

	/** Writes a field only when its value changed, so its readers don't rerun on an equal copy. */
	#set<K extends keyof this>(key: K, value: this[K]): void {
		if (!same(this[key], value)) this[key] = value;
	}

	#upsertWorker(w: Worker): void {
		const row = this.workers.get(w.id);
		if (row) return void patch(row, w, true);
		const fresh = $state({ ...w });
		this.workers.set(w.id, fresh);
	}
}

/** The admin page's one store. Only the browser's admin channel writes it, so the server's copy stays empty. */
export const adminStore = new AdminStore();
