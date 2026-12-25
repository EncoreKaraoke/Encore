// The room's reacts for T-04 (NEW-08, tiers 2-4): the tiers and the margin particles over the TV's cheers aggregate,
// one timer for their next change of their own. The header stack, the edge glow, the particles and the tally all read
// this one state (ENC-NGTV-006).
import type { CheerKind, CheerSender, ReactionBurst } from '$lib/contract';
import { createParticles, type Particle } from './particles';
import { createTiers, KINDS, type Fans, type TierView } from './tiers';

type Kinds = Partial<Record<CheerKind, number>>;

export interface ReactsFeed {
	total?: number;
	kinds?: Kinds;
	recent: readonly ReactionBurst[];
	/** Each person's count, so one fan's combo can't raise the tier alone. */
	senders?: readonly CheerSender[];
}

const fansOf = (s: readonly CheerSender[] | undefined): Fans | undefined =>
	s && Object.fromEntries(s.map((x) => [x.by.singerId, x.n]));

export class RoomReacts {
	view = $state.raw<TierView>({ tier: 1, dominant: 'clap', stack: [], more: 0, total: 0, maxAt: null });
	particles = $state.raw<Particle[]>([]);
	/** The newest emoji a cheer sent: an emoji kind's face. */
	emoji = $state<string | undefined>(undefined);

	#tiers: ReturnType<typeof createTiers>;
	#pts: ReturnType<typeof createParticles>;
	#last: Kinds;
	#timer: ReturnType<typeof setTimeout> | null = null;
	/** Reduced motion: the tiers and counts, no particles (AT-TV-18). */
	#still: () => boolean;
	#clock: () => number;

	constructor(history: ReactsFeed, opts: { still?: () => boolean; clock?: () => number; rand?: () => number } = {}) {
		this.#clock = opts.clock ?? (() => performance.now());
		this.#still = opts.still ?? (() => false);
		this.#tiers = createTiers({ ...history, fans: fansOf(history.senders) }, this.#clock());
		this.#pts = createParticles(opts.rand);
		this.#last = { ...history.kinds };
		this.view = this.#tiers.at(this.#clock());
		this.emoji = newestEmoji(history.recent);
	}

	/** A delta's cheers. */
	offer(feed: ReactsFeed): void {
		const now = this.#clock();
		const kinds = feed.kinds ?? {};
		const fresh: Kinds = {};
		for (const k of KINDS) {
			const n = (kinds[k] ?? 0) - (this.#last[k] ?? 0);
			if (n > 0) fresh[k] = n;
		}
		this.#last = { ...kinds };
		this.emoji = newestEmoji(feed.recent) ?? this.emoji;
		const view = this.#tiers.offer(feed.total, kinds, now, fansOf(feed.senders));
		this.view = view;
		if (this.#still()) this.#pts.clear();
		else this.#pts.spawn(view.tier, fresh, now, { dominant: view.dominant, maxAt: view.maxAt, emoji: this.emoji });
		this.particles = this.#pts.prune(now);
		this.#arm();
	}

	/** A new song: tier 1 and no particles, the windows counting from its cheers. */
	clear(feed: ReactsFeed): void {
		const now = this.#clock();
		this.#tiers.clear(feed.total ?? 0, feed.kinds ?? {}, now, fansOf(feed.senders));
		this.#pts.clear();
		this.#last = { ...feed.kinds };
		this.view = this.#tiers.at(now);
		this.particles = [];
		this.#arm();
	}

	/** Stops the timer, on teardown or while the tiers are hidden; `clear` starts it again. */
	destroy(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
	}

	#tick = () => {
		this.#timer = null;
		const now = this.#clock();
		const view = this.#tiers.at(now);
		// Only a change re-renders: the check runs 4 times a second while a tier is up.
		if (keyOf(view) !== keyOf(this.view)) this.view = view;
		const live = this.#pts.prune(now);
		if (live.length !== this.particles.length) this.particles = live;
		this.#arm();
	};

	#arm(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		const now = this.#clock();
		const waits = [this.#tiers.nextIn(now), this.#pts.nextIn(now)].filter((x): x is number => x !== null);
		if (!waits.length) return;
		this.#timer = setTimeout(this.#tick, Math.max(16, Math.min(...waits)));
	}
}

const keyOf = (v: TierView) => `${v.tier}|${v.dominant}|${v.stack.join()}|${v.more}|${v.total}|${v.maxAt}`;

function newestEmoji(recent: readonly ReactionBurst[]): string | undefined {
	for (let i = recent.length - 1; i >= 0; i--) if (recent[i]!.emoji) return recent[i]!.emoji;
	return undefined;
}
