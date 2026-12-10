// A-25 TV extras: what each row shows, worked out from D-48's catalogue and state. Pure, so the page only draws it.
import type { TvExtraDef, TvExtraKey, TvExtraState, TvExtrasAdmin } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { clockOf } from './worker';

const k = t.admin.tvExtras;

export interface ExtraRow {
	key: TvExtraKey;
	label: string;
	what: string;
	fallback: string;
	budget: string;
	/** The group's footnote: the budget, and "On since {time}." while it is on (§5). */
	footnote: string;
	/** The box's switch. */
	enabled: boolean;
	/** The row's Tag, only for Turned off automatically: the switch already says on or off. */
	chip?: { kind: 'warn'; text: string };
	/** Only for an auto-off row: the plate's where-and-when line, and each part for the confirm's extra line. */
	autoOff?: { line: string; time: string; screen: string };
}

/** A def's copy, through the `admin.tvExtras.key.{name}.label` key it names (03 D-48: labels are keys, never shown raw). */
function copyOf(def: TvExtraDef): { label: string; what: string; fallback: string } {
	const name = def.label.split('.')[3] ?? '';
	// shortcut: a def with no copy yet reads by its key; a new extra ships its four strings with it (A-25 §11).
	return k.key[name] ?? { label: def.key, what: '', fallback: '' };
}

/** One row per listed def, in the catalogue's order; a listed key with no state yet reads as its default. */
export function extraRows(x: TvExtrasAdmin, locale?: string): ExtraRow[] {
	const byKey = new Map<TvExtraKey, TvExtraState>(x.state.map((s) => [s.key, s]));
	const names = new Map(x.screens.map((s) => [s.id, s.name]));
	return x.defs
		.filter((d) => d.listed)
		.map((def) => {
			const s = byKey.get(def.key);
			const copy = copyOf(def);
			const status = s?.status ?? (def.default ? 'on' : 'off');
			const budget = k.budget(def.budget.maxLayers, def.budget.maxAnimations, def.budget.heapMb);
			const since = status === 'on' && s?.onSince ? k.onSince(clockOf(s.onSince, locale)) : '';
			const row: ExtraRow = {
				key: def.key,
				...copy,
				budget,
				footnote: [budget, since].filter(Boolean).join(' '),
				// The auto-off row's switch reads off: the extra is off, and the chip says why (§5).
				enabled: status === 'on',
				...(status === 'auto-off' && { chip: { kind: 'warn' as const, text: k.chip.autoOff } })
			};
			if (status === 'auto-off' && s?.autoOff) {
				// A screen removed since is named by its id, so the line always names something (§7).
				const screen = names.get(s.autoOff.screenId) || s.autoOff.screenId;
				const time = clockOf(s.autoOff.at, locale);
				row.autoOff = { line: k.autoOffWhere(screen, time), time, screen };
			}
			return row;
		});
}
