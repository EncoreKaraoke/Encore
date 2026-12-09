// T-04 §8 (#3678, #4383): a line change's glide, planned from each row's laid-out box now and before.

export interface RowBox {
	top: number;
	height: number;
}

/** A row's FLIP from its old box: `dy` to translate by, and `scale` only when its size changed. */
export interface GlideMove {
	dy: number;
	scale: number | null;
}

/** A move under this many px with no size change snaps: a glide no one sees still costs an animation (#4383). */
const MIN_MOVE_PX = 2;

/** One move per row (null: no glide), and the shift a row new to the stack fades in from (0: none). */
export function planGlide(rows: readonly (RowBox & { was?: RowBox })[]): {
	moves: (GlideMove | null)[];
	enter: number;
} {
	let enter = 0;
	const moves = rows.map(({ top, height, was }) => {
		if (!was || !height || !was.height) return null;
		const dy = was.top - top;
		const s = was.height / height;
		const sized = Math.abs(s - 1) >= 0.01;
		if (!sized && Math.abs(dy) <= MIN_MOVE_PX) return null;
		enter = dy;
		return { dy, scale: sized ? s : null };
	});
	return { moves, enter };
}
