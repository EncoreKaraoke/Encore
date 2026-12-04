// S-08 (D-24, #2471): what one `GET /api/me` answer says on `/removed`. Only the removed singer back in the room is
// the remover's Undo; a joined session for someone else (a rejoin in another tab, or Join again) is not.

export type RestoreCheck = 'restored' | 'someone-else' | 'not-yet';

export function restoreCheck(status: number | null, body: unknown, removedId: string | undefined): RestoreCheck {
	if (status !== 200) return 'not-yet';
	const id = (body as { singer?: { id?: unknown } } | null)?.singer?.id;
	return removedId && id === removedId ? 'restored' : 'someone-else';
}
