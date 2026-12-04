// #2305: a wanted toast wakes every mounted toaster (the phone layout's and EncToaster), not only the last to
// register; one that unmounts stops being woken; one that registers after a toast was wanted loads at once.
import { expect, mock, test } from 'bun:test';
import { need, whenToastNeeded } from '$lib/ui/toast-wake';

test('a toast wakes every registered toaster, an unregistered one no more, and a late one at once', () => {
	const layout = mock(() => {});
	const enc = mock(() => {});
	whenToastNeeded(layout);
	const stopEnc = whenToastNeeded(enc);
	expect(layout).not.toHaveBeenCalled();

	need();
	expect(layout).toHaveBeenCalledTimes(1);
	expect(enc).toHaveBeenCalledTimes(1);

	stopEnc();
	need();
	expect(layout).toHaveBeenCalledTimes(2);
	expect(enc).toHaveBeenCalledTimes(1);

	const late = mock(() => {});
	whenToastNeeded(late);
	expect(late).toHaveBeenCalledTimes(1);
});
