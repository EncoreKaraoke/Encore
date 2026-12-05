<script lang="ts">
	/* "Same song?" in the host's Manage (proposal 33, PR 4): each likely pair, the version to keep, Merge or
	   They're different. Host only; see docs/FRONTEND.md#the-ready-shelf. */
	import { songDisplay, type LibrarySizes, type Media } from '$lib/contract';
	import { formatBytes } from '$lib/library-browse';
	import { formatDuration } from '$lib/video-kind';
	import { Button } from '$lib/components/ui/button';
	import Icon from '$lib/ui/Icon.svelte';
	import { toast } from '$lib/ui/toast';

	let {
		pairs,
		library,
		sizes,
		onchanged
	}: {
		pairs: [string, string][];
		library: Media[];
		sizes: LibrarySizes | null;
		/** A pair was merged or set apart; re-read the library, the sizes and the pairs. */
		onchanged: () => void;
	} = $props();

	const byId = $derived(new Map(library.map((m) => [m.id, m])));
	const shown = $derived(
		pairs.flatMap(([a, b]) => {
			const x = byId.get(a);
			const y = byId.get(b);
			return x && y ? [{ key: `${a}|${b}`, songs: [x, y] as const }] : [];
		})
	);
	/** The version each pair keeps, by pair key: none until the host picks. */
	let keeping = $state<Record<string, string>>({});
	let busy = $state(false);

	const SOURCE: Record<Media['source'], string> = { youtube: 'YouTube', local: 'File', spotify: 'Spotify' };
	function facts(m: Media): string {
		const info = sizes?.songs[m.id];
		return [
			SOURCE[m.source],
			formatDuration(m.durationSec),
			info ? formatBytes(info.bytes) : null,
			info?.plays ? `sung ${info.plays}×` : null
		]
			.filter(Boolean)
			.join(' · ');
	}

	async function post(path: string, body: Record<string, unknown>): Promise<boolean> {
		busy = true;
		try {
			// shim: legacy-adapter. D-03 moved these to /api/admin/library/*; the error text is in `detail.message`.
			const res = await fetch(`/api/admin/library/${path}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (res.ok) return true;
			const out = (await res.json().catch(() => ({}))) as { detail?: { message?: string } };
			toast.error(out.detail?.message ?? "Couldn't change those songs", { duration: 4000 });
			return false;
		} catch {
			toast.error("Couldn't reach the server", { duration: 4000 });
			return false;
		} finally {
			busy = false;
		}
	}

	async function merge(key: string, songs: readonly [Media, Media]) {
		const keepId = keeping[key];
		const drop = songs.find((m) => m.id !== keepId);
		if (!keepId || !drop) return;
		if (await post('merge', { keepId, dropId: drop.id })) {
			toast('Merged', { duration: 3000 });
			onchanged();
		}
	}

	async function different(songs: readonly [Media, Media]) {
		if (await post('different', { mediaIds: songs.map((m) => m.id) })) onchanged();
	}
</script>

<section class="same" aria-label="Same song?" data-testid="same-song">
	{#each shown as pair (pair.key)}
		<div class="pair" role="group" aria-label={songDisplay(pair.songs[0]).title} data-testid="same-pair">
			{#each pair.songs as m (m.id)}
				{@const on = keeping[pair.key] === m.id}
				<button
					class="pick"
					class:on={on}
					aria-pressed={on}
					data-testid="same-keep"
					onclick={() => (keeping = { ...keeping, [pair.key]: m.id })}
				>
					<span class="mark" aria-hidden="true"
						>{#if on}<Icon name="check" />{/if}</span
					>
					<span class="txt">
						<span class="t">{songDisplay(m).title}</span>
						<span class="f">{facts(m)}</span>
					</span>
				</button>
			{/each}
			<div class="acts">
				<Button variant="ghost" size="tap" disabled={busy} onclick={() => different(pair.songs)}>
					They're different
				</Button>
				<Button
					variant="secondary"
					size="tap"
					disabled={busy || !keeping[pair.key]}
					data-testid="same-merge"
					onclick={() => merge(pair.key, pair.songs)}
				>
					Merge
				</Button>
			</div>
		</div>
	{/each}
</section>

<style>
	.same {
		display: grid;
		gap: var(--space-sm);
		margin-bottom: var(--space-md);
	}
	.pair {
		display: grid;
		gap: var(--space-2xs);
		padding: var(--space-sm);
		border-radius: var(--radius-sm);
		background: var(--card2);
	}
	.pick {
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		min-height: var(--tap);
		padding: var(--space-2xs) var(--space-xs);
		border: 1px solid var(--role-rule);
		border-radius: var(--radius-sm);
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.pick.on {
		border-color: var(--accent);
	}
	.mark {
		display: grid;
		place-items: center;
		flex: none;
		width: 20px;
		height: 20px;
		border: 1px solid var(--ink-dim);
		border-radius: 50%;
		color: var(--accent);
	}
	.pick.on .mark {
		border-color: var(--accent);
	}
	.txt {
		display: grid;
		min-width: 0;
	}
	.t {
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.f {
		color: var(--ink-dim);
		font-size: var(--ph-text-sm);
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-xs);
	}
</style>
