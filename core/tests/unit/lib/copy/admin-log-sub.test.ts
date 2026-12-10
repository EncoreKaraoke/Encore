// The Song making log's sub line (A-24 §8) joins only the parts it has: a song with no artist starts at its length.
import { expect, test } from 'bun:test';
import { t as admin } from '$lib/copy/en-admin';

test('#4565: the log sub line with no artist has no leading dot', () => {
	// The copy keeps a dot on its word's line (a no-break space before it), so `\s` stands for either space.
	expect(admin.admin.log.sub('', '3:12', 4)).toMatch(/^3:12 long\s·\ssung 4 times$/);
	expect(admin.admin.log.sub('ABBA', '3:12', 4)).toMatch(/^ABBA\s·\s3:12 long\s·\ssung 4 times$/);
});
