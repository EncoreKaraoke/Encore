// AT-W-29 (wide.md §5): on the wide canvas, a string about the device in your hand names it "this device", not "this
// phone"; "Phone settings" is "This device", and your other phones are your other devices. "Every phone" in the
// room keeps its word, as wide.md's own Feature on every phone does.
const SWAPS: readonly [RegExp, string][] = [
	[/\bPhone settings\b/g, 'This device'],
	[/\bThis phone\b/g, 'This device'],
	[/\b(?:this|your|my) phone\b/g, 'this device'],
	[/\bOther phones\b/g, 'Other devices'],
	[/\bother phones\b/g, 'other devices'],
	[/\bany phone\b/g, 'any device']
];

export const deviceWords = (s: string): string => SWAPS.reduce((out, [from, to]) => out.replace(from, to), s);
