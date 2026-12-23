// ENC-NGF-004: where an anchored popover sits (shell.md §4, rules.md NG-060 §2). Below its ⋯, or above it when the
// menu would reach the mini-player; its right edge on the ⋯'s.

export interface Placement {
	up: boolean;
	/** CSS `top` for a menu below its ⋯, `bottom` for one above it; px from the viewport's edge. */
	y: number;
	/** CSS `right`, px from the viewport's right edge. */
	right: number;
	/** The room on that side, px: a menu taller than it scrolls inside it. */
	max: number;
}

/**
 * `anchor` is the ⋯'s box, `height` the menu's, `floor` the room the mini-player takes at the bottom (`--dock-h`) and
 * `gap` the step between the ⋯ and the menu. Below when it fits above the floor; otherwise above, unless below
 * still has more room (a ⋯ near the top of a short screen).
 */
export function place(
	anchor: Pick<DOMRect, 'top' | 'bottom' | 'right'>,
	height: number,
	view: { width: number; height: number },
	floor: number,
	gap: number
): Placement {
	const right = Math.max(0, view.width - anchor.right);
	const below = view.height - floor - gap - anchor.bottom;
	const above = anchor.top - gap;
	if (height + gap <= below || below >= above)
		return { up: false, y: anchor.bottom + gap, right, max: Math.max(0, below) };
	return { up: true, y: view.height - anchor.top + gap, right, max: Math.max(0, above) };
}

/** A CSS length as px: `5.25rem`, `84px` or nothing (0). Only the units the shell writes to `--dock-h`. */
export function cssPx(value: string, rootPx: number): number {
	const v = value.trim();
	const n = parseFloat(v);
	if (!Number.isFinite(n)) return 0;
	return v.endsWith('rem') ? n * rootPx : n;
}
