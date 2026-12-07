// D-06 in the fixture moments: who's cheering goes out by first name, as the room's own tally sends it.
import { expect, test } from 'bun:test';
import { readMoment } from '$lib/server/dev/fixtures';

test("a moment's cheering names are first names, not the file's singer ids", () => {
	expect(readMoment('finale').cheers?.cheering).toEqual(['Jo']);
	expect(readMoment('theo').cheers?.cheering.slice(0, 2)).toEqual(['Jo', 'Priya']);
});
