// ENC-NGYOU-002 (AT-YOU-05, G-17): delete a playlist, then Playlists takes the page's place, so Back never reopens it,
// and the toast's Undo brings it back there. Shared by the playlist page (phone alert) and Playlist options (wide).
import { tick } from 'svelte';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { toast } from '$lib/components/enc/toast/toast';
import Close from '$lib/components/enc/icons/Close.svelte';
import { hasAppEntryBefore } from '$lib/client/shell/back';
import { playlists } from './playlists.svelte';

/** Throws `{ code }` when the server refuses, so the confirm stays open and says Couldn't save. `leave` runs once the
 *  server has answered, before Playlists takes this entry's place (Playlist options steps back off its own entry). */
export async function deletePlaylist(id: string, name: string, leave?: () => Promise<void>): Promise<void> {
	const body = await api.delete<{ undo: string }>(`/api/me/playlists/${encodeURIComponent(id)}`);
	// Deleted on another phone first: it's gone all the same, so it leaves this phone's list too, with no toast (#5029).
	if (!body.ok && body.code === 'not_found') {
		playlists.drop(id);
		return toPlaylists(leave);
	}
	if (!body.ok) throw { code: body.code };
	const undo = body.data.undo;
	playlists.drop(id);
	await toPlaylists(leave);
	toast.undo(t.playlist.toast.deleted(name), { kind: 'local', run: () => void restore(id, undo) }, { icon: Close });
}

/** Back one entry when it is the app's own (Playlist options over its playlist), so the next replace takes the
 *  playlist's entry rather than leaving it under the new one. */
export async function backOne(): Promise<void> {
	if (!hasAppEntryBefore()) return;
	const popped = new Promise<void>((done) => addEventListener('popstate', () => done(), { once: true }));
	history.back();
	await popped;
}

async function toPlaylists(leave?: () => Promise<void>): Promise<void> {
	await leave?.();
	await goto(resolve('/playlists'), { replaceState: true });
	await tick();
	document.querySelector<HTMLElement>('[data-screen="G-12"] h1')?.focus();
}

/** Undo: the list back at its old place in Playlists (D-08's restore, within the toast's 5 s). */
async function restore(id: string, undo: string): Promise<void> {
	const res = await api.post(`/api/me/playlists/${encodeURIComponent(id)}/restore`, { undo });
	if (!res.ok) toast.fail(t.state.couldntSave);
	await playlists.load();
}
