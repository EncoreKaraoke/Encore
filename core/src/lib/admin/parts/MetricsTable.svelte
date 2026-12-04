<!-- 00-shell §6 MetricsTable (A-23, A-24): the admin table. At 44em and under each row becomes a card of label and value
  pairs (each cell carries its column as `data-l`, the header stays for screen readers); at 30em and under, two pairs
  to a row, the first cell across the top. `cell` renders a cell when the screen needs more than its text. -->
<script lang="ts" module>
	export type MetricsColumn = { id: string; label: string; num?: boolean; wide?: boolean };
</script>

<script lang="ts" generics="Row extends Record<string, unknown>">
	import type { Snippet } from 'svelte';

	interface Props {
		caption?: string;
		columns: MetricsColumn[];
		rows: Row[];
		cell?: Snippet<[string, Row]>;
	}
	let { caption, columns, rows, cell }: Props = $props();
</script>

<table class="tbl" data-part="metrics-table">
	{#if caption}<caption class="vh">{caption}</caption>{/if}
	<thead>
		<tr>
			{#each columns as c (c.id)}<th scope="col" class:n={c.num}>{c.label}</th>{/each}
		</tr>
	</thead>
	<tbody>
		{#each rows as row, i (i)}
			<tr>
				{#each columns as c (c.id)}
					<td class:n={c.num} class:wide={c.wide} data-l={c.label}
						>{#if cell}{@render cell(c.id, row)}{:else}{row[c.id] ?? ''}{/if}</td
					>
				{/each}
			</tr>
		{/each}
	</tbody>
</table>

<style>
	.tbl {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--enc-font-size-phone-small);
		font-variant-numeric: tabular-nums;
	}
	th {
		padding: var(--enc-space-xs) var(--enc-space-sm);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		color: var(--enc-color-text-secondary);
		font-weight: var(--enc-font-weight-semibold);
		text-align: left;
	}
	td {
		padding: var(--enc-space-xs) var(--enc-space-sm);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		overflow-wrap: anywhere;
		vertical-align: top;
	}
	.n {
		text-align: right;
	}
	tr:last-child td {
		border-bottom: 0;
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	@media (width <= 44em) {
		thead {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		.tbl,
		tbody,
		tr,
		td {
			display: block;
			width: 100%;
		}
		tr {
			padding: var(--enc-space-xs) 0;
			border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		}
		tr:last-child {
			border-bottom: 0;
		}
		td {
			display: flex;
			justify-content: space-between;
			gap: var(--enc-space-md);
			padding: var(--enc-space-3xs) var(--enc-space-sm);
			border: 0;
			text-align: right;
		}
		td::before {
			content: attr(data-l);
			flex: none;
			max-width: 50%;
			color: var(--enc-color-text-secondary);
			text-align: left;
		}
		td:first-child {
			font-weight: var(--enc-font-weight-bold);
		}
	}
	/* R4B-05: a small phone (or 130 % text) puts two pairs to a row, each label above its value. */
	@media (width <= 30em) {
		tr {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--enc-space-2xs) var(--enc-space-md);
		}
		td,
		td.n {
			display: grid;
			gap: 0;
			justify-content: stretch;
			text-align: left;
		}
		td::before {
			max-width: none;
			font-size: var(--enc-font-size-phone-min);
			font-weight: var(--enc-font-weight-regular);
		}
		td:first-child,
		td.wide {
			grid-column: 1 / -1;
		}
	}
</style>
