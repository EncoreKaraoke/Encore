// C-24's one sheet, shared by every locked control (Skip, the line, End the night, Edit crate) and by a refused op:
// a control opens it, the (client) layout's PartyLocked shows it. An event sheet, so no history entry (AR-34).
import type { RoomControl } from '$lib/contract';

export const lockedSheet = $state<{ control: RoomControl | null }>({ control: null });

export function openLocked(control: RoomControl): void {
	lockedSheet.control = control;
}
