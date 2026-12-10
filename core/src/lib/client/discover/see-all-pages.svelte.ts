// G-07 See all's pages: the streamed first page, then each next one joined on (no song twice, AR-13).
import type { ApiResult } from '$lib/party/api';
import type { SeeAllShelfId, ShelfPage, Song } from '$lib/contract';
import { joinPages, type SeeAllFilter } from './see-all';

type Get = <T>(path: string) => Promise<ApiResult<T>>;

export class ShelfPages {
	/** Undefined while the first page of a new shelf loads; null when it failed. */
	head = $state<ShelfPage | null | undefined>(undefined);
	rows = $state<Song[]>([]);
	next = $state<string | undefined>(undefined);
	more = $state(false);
	/** The last next page failed (#4914): the list says so, with Try again, instead of just ending. */
	moreFailed = $state(false);

	#get: Get;
	#shelf: SeeAllShelfId | undefined;
	#f: SeeAllFilter = 'all';
	#first: Promise<ShelfPage | null> | undefined;

	constructor(get: Get) {
		this.#get = get;
	}

	/** A first page on its way. A chip filters in place (G-07 §6, #4913): the head and rows stay up while it loads, so
	 *  focus stays on the chip; only another shelf starts from Loading. No next page until the new one lands. */
	show(shelf: SeeAllShelfId, f: SeeAllFilter, first: Promise<ShelfPage | null>): void {
		if (shelf !== this.#shelf) {
			this.head = undefined;
			this.rows = [];
		}
		this.#shelf = shelf;
		this.#f = f;
		this.#first = first;
		this.next = undefined;
		this.moreFailed = false;
		void first.then((pg) => {
			if (first !== this.#first) return;
			this.head = pg;
			this.rows = pg?.songs ?? [];
			this.next = pg?.next;
		});
	}

	/** The next page, once the last rows come near (G-07 §5), or from Try again. */
	async loadMore(): Promise<void> {
		const first = this.#first;
		if (!this.next || this.more || !this.#shelf) return;
		this.more = true;
		this.moreFailed = false;
		const q = new URLSearchParams({ cursor: this.next, ...(this.#f === 'ready' ? { f: this.#f } : {}) });
		const body = await this.#get<ShelfPage>(`/api/room/shelves/${this.#shelf}?${q}`);
		this.more = false;
		if (first !== this.#first) return;
		if (!body.ok) {
			this.moreFailed = true;
			return;
		}
		this.rows = joinPages(this.rows, body.data.songs);
		this.next = body.data.next;
	}
}
