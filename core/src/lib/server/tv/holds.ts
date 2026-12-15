// The TV's between-songs cards (D-21, D-22, D-09, D-17): a phase change (T-09), a newly featured crate (T-10) and
// "Show the night" (T-11) each hold their scene for the server's own time (`TvTimings`), never over a song: one asked
// for mid-song waits for the stage to clear. One shows at a time, in the order asked. Pure; the room hub feeds it the
// clock and whether the stage is clear. Relative imports only: server.ts reaches this.
import type { Phase, TvTimings } from '../../contract/state';
import type { SceneInput } from './scene';

type Hold = NonNullable<SceneInput['hold']>;
type Ask = Omit<Hold, 'endsAt'>;

const LENGTH: Record<Hold['kind'], keyof TvTimings> = { phase: 'phaseMs', featured: 'featuredMs', 'so-far': 'soFarMs' };

export class TvHolds {
	#shown: Hold | null = null;
	#waiting: Ask[] = [];
	/** A card has shown since the stage last held a song. */
	#gapCard = false;
	#cut = false;

	/** `keep` takes the undo of each change, for a command that throws to run (`state.onRollback`, #5727). */
	constructor(
		private readonly timings: TvTimings,
		private readonly keep: (undo: () => void) => void = () => {}
	) {}

	#saving(): void {
		const was = { shown: this.#shown, waiting: [...this.#waiting], gapCard: this.#gapCard, cut: this.#cut };
		this.keep(() => {
			[this.#shown, this.#waiting, this.#gapCard, this.#cut] = [was.shown, was.waiting, was.gapCard, was.cut];
		});
	}

	/** A card the room asked for. A new phase change replaces the phase card on show or waiting (an Undo within the
	 *  minute shows the way back, D-22) and goes ahead of every waiting card. A featured crate goes right behind a
	 *  phase card waiting or on show, since a phase start features its crate (D-09); any other card waits its turn,
	 *  once. */
	ask(card: Ask): void {
		this.#saving();
		const rest = this.#waiting.filter((a) => a.kind !== card.kind);
		if (card.kind === 'featured') {
			// A second crate featured while T-10 shows the first: the card on show already draws the new one, so it
			// starts its own time now rather than running out the old card's and then showing again; still behind a
			// phase card waiting (#5023).
			const restart = this.#shown?.kind === 'featured';
			if (restart) this.#cutShown();
			if (restart || rest[0]?.kind === 'phase' || this.#shown?.kind === 'phase') {
				const lead = rest[0]?.kind === 'phase' ? 1 : 0;
				return void (this.#waiting = [...rest.slice(0, lead), card, ...rest.slice(lead)]);
			}
		}
		if (card.kind !== 'phase') return void (this.#waiting = [...rest, card]);
		if (this.#shown?.kind === 'phase') this.#cutShown();
		this.#waiting = [card, ...rest];
	}

	/** The card on show ends early (an ask replaces it, or its crate went): what replaces it takes this gap, and with
	 *  nothing to show the hub starts the waiting turn itself (`cut`, #5351). */
	#cutShown(): void {
		this.#shown = null;
		this.#gapCard = false;
		this.#cut = true;
	}

	/** Whether a card on show was cut short since the last call. */
	cut(): boolean {
		this.#saving();
		const was = this.#cut;
		this.#cut = false;
		return was;
	}

	/** The night closed: nothing it asked for shows in the next party (D-23). */
	clear(): void {
		this.#saving();
		this.#shown = null;
		this.#waiting = [];
	}

	/** The card a featured crate's end takes with it (D-09: deleted or unfeatured while T-10 shows). */
	drop(kind: Hold['kind']): void {
		this.#saving();
		if (this.#shown?.kind === kind) this.#cutShown();
		this.#waiting = this.#waiting.filter((a) => a.kind !== kind);
	}

	/** The card on show at `now`: the one showing until its end, else the next waiting one, from now, when the stage
	 *  is clear; null over a song (AR-40) and when none is asked for. `turnWaits`: a turn is ready to start, so the gap
	 *  gets one card (T-09 first if both wait) and the rest wait for the next gap (#5264). The hub calls this on every
	 *  broadcast, so a card gets its end from core's clock whether or not a TV is there. */
	at(now: number, stageClear: boolean, turnWaits = false): Hold | null {
		this.#saving();
		if (this.#shown && now >= this.#shown.endsAt) this.#shown = null;
		if (!stageClear) {
			this.#gapCard = false;
			return null;
		}
		if (!this.#shown && this.#waiting.length && !(turnWaits && this.#gapCard)) {
			const next = this.#waiting.shift()!;
			this.#shown = { ...next, endsAt: now + this.timings[LENGTH[next.kind]] };
			this.#gapCard = true;
		}
		return this.#shown;
	}

	/** The card on show at `now`: the next turn waits for it (#5264). One still waiting does not hold it. */
	due(now: number): boolean {
		return !!this.#shown && now < this.#shown.endsAt;
	}

	/** A person's Play ends the card on show; any card behind it keeps waiting (#5264). */
	end(): void {
		this.#saving();
		this.#shown = null;
	}

	/** When the card on show ends, for the hub's one timer; null with none. */
	endsAt(): number | null {
		return this.#shown?.endsAt ?? null;
	}
}

/** A phase card from the phase the TV last showed to the one the room switched to. */
export const phaseAsk = (from: Phase | undefined, to: Phase): Ask => ({ kind: 'phase', ...(from && { from }), to });
