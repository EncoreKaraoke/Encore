// #5429: a check's hide and ask stamps reference the participant; nobody (an admin with no phone, or a deleted
// participant) is a null `*_by`, and the stamp still holds.
import { test, expect } from 'bun:test';
import { eq } from 'drizzle-orm';
import { migratedDb, seedRows } from '$lib/server/db/test-db';
import { participants } from '$lib/server/db/schema';
import { CheckState } from '$lib/server/checks/repository';

test('a stamp by nobody, or by a participant since deleted, still hides and asks, naming nobody', () => {
	const db = seedRows(migratedDb(), { participants: ['ana'], room: 'r1' });
	const marks = new CheckState(db);
	marks.hide('r1', 'sound', { by: { singerId: '' }, at: 5 });
	marks.hide('r1', 'test', { by: { singerId: 'ana' }, at: 6 });
	marks.ask('r1', 'test', { by: { singerId: 'ana' }, at: 7 });
	expect(marks.marks('r1').get('sound')).toEqual({ hidden: { by: { singerId: '' }, at: 5 }, asked: undefined });
	expect(marks.marks('r1').get('test')?.hidden).toEqual({ by: { singerId: 'ana' }, at: 6 });
	db.delete(participants).where(eq(participants.id, 'ana')).run();
	expect(marks.marks('r1').get('test')).toEqual({
		hidden: { by: { singerId: '' }, at: 6 },
		asked: { by: { singerId: '' }, at: 7 }
	});
});
