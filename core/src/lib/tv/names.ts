// TVS-12: a name inside a sentence sits in its own <bdi>, so a right-to-left name never reorders the words around it.
// The copy builds the sentence as plain text; a screen passes `markName` for each name, and `Named.svelte` splits the
// marked text back into words and names. The two marks are control characters no name or copy string holds, split
// out before anything is drawn (as NoticeSentence's stand-ins).
const OPEN = String.fromCharCode(1);
const SHUT = String.fromCharCode(2);
const SPLIT = new RegExp(`${OPEN}(.*?)${SHUT}`);

/** How a name sits in a sentence: plain for text, `markName` for a screen that draws it. */
export type NameMark = (name: string) => string;
export const plainName: NameMark = (name) => name;
export const markName: NameMark = (name) => `${OPEN}${name}${SHUT}`;

/** The marked sentence in parts: the even ones are words, the odd ones names (`split` with a capture group). */
export const nameParts = (text: string): string[] => text.split(SPLIT);
