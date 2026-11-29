// The More sheet's pictures (#1467), one lazy module so /tv and the phone entry carry a single import for all of
// them (ui/ReactionGlyph.svelte). Each SVG is still its own cached file.
import party from './more/party.svg';
import wow from './more/wow.svg';
import love from './more/love.svg';
import cool from './more/cool.svg';
import dance from './more/dance.svg';
import mic from './more/mic.svg';
import notes from './more/notes.svg';
import rock from './more/rock.svg';
import hundred from './more/hundred.svg';
import crown from './more/crown.svg';
import sparkles from './more/sparkles.svg';
import raise from './more/raise.svg';

export const MORE: Record<string, string> = {
	party,
	wow,
	love,
	cool,
	dance,
	mic,
	notes,
	rock,
	hundred,
	crown,
	sparkles,
	raise
};
