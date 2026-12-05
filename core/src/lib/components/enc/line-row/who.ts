/** R2-12: a line row's name for one of its people, You when it is yours. Lead and partner are each checked against
 *  your own id, so a duet you joined reads "Alex + You". */
export const rowName = (person: { id: string; firstName: string }, me: string | undefined, you: string): string =>
	person.id === me ? you : person.firstName;
