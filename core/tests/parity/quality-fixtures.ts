// One page per `quality(page)` check that makes exactly that check fail (ENC-FND-012), and one clean page.
import type { Check, QualityOptions } from './quality';

export interface QualityFixture {
	check: Check | 'clean';
	html: string;
	opts?: QualityOptions;
	/** Motion on instead of the parity project's reduced motion. */
	motion?: true;
	/** The readable message the check must give. */
	message?: RegExp;
}

// Light text on dark, 48 px targets, a ring on focus: the page every fixture starts from.
const BASE = `<style>
html{background:#101018;color:#f4f4f8;font:16px/1.4 sans-serif}
body{margin:0;padding:16px;width:320px}
button{min-width:48px;min-height:48px;background:#2a2a40;color:#fff;border:0;font:inherit}
button:focus-visible{outline:3px solid #ffd84a}
</style>`;
const page = (body: string, head = '') => `<!doctype html><html><head>${BASE}${head}</head><body>${body}</body></html>`;
/** A one-box code input whose box is marked active while the input has focus, as G-02's (#3755); `ring` styles it. */
const otp = (ring: string) =>
	page(
		'<div role="group" aria-label="Room code"><input aria-label="Room code"><div data-slot="input-otp-slot"></div></div>' +
			'<script>const i = document.querySelector("input"), s = document.querySelector("[data-slot]");' +
			'i.onfocus = () => (s.dataset.active = "true"); i.onblur = () => delete s.dataset.active;</script>',
		'<style>input{width:48px;height:48px;outline:none;border:0}[data-slot]{width:48px;height:48px}' +
			`[data-slot][data-active="true"]{${ring}}</style>`
	);

export const FIXTURES: QualityFixture[] = [
	{ check: 'clean', html: page('<h1>Theo is singing</h1><button>Add</button><button>Clap</button>') },
	{
		check: 'errors',
		html: page('<p>Hi</p><script>console.error("boom"); null.x</script>'),
		message: /console error: boom|JS error/
	},
	{
		check: 'sideways-scroll',
		html: page('<div style="width:900px">Too wide</div>'),
		message: /the page scrolls sideways: \d+ px of content in \d+ px/
	},
	{
		check: 'clipped-text',
		html: page('<p style="width:60px;height:24px;overflow:hidden;white-space:nowrap">A title far too long</p>'),
		message: /"A title far too long" is cut by p/
	},
	{
		check: 'word-split',
		html: page('<p style="width:40px;overflow-wrap:break-word">Supercalifragilistic</p>'),
		message: /"Supercalifragilistic" breaks across lines/
	},
	{
		check: 'tap-target',
		html: page('<button style="min-width:0;min-height:0;width:30px;height:30px">x</button>'),
		message: /button "x" is 30 × 30 px, under 44 × 44/
	},
	{
		check: 'tap-target',
		html: page('<button style="min-width:0;min-height:0;width:46px;height:46px">x</button>'),
		opts: { surface: 'tv' },
		message: /is 46 × 46 px, under 48 × 48/
	},
	{
		check: 'contrast',
		html: page('<div style="background:#101018"><p style="color:#33334a">Dim words</p></div>'),
		message: /p "Dim words" is 1\.\d+ : 1, under 4\.5 : 1/
	},
	{
		check: 'colour-name',
		html: page('<span style="--c:var(--enc-color-singer-1);color:#ff7ac8"><i aria-hidden="true">T</i></span>'),
		message: /shows a singer colour with no name beside it/
	},
	// #2203: a colour a class sets is scanned too.
	{
		check: 'colour-name',
		html: page(
			'<span class="sc"><i aria-hidden="true">T</i></span>',
			'<style>.sc{display:inline-block;width:24px;height:24px;color:#101018;background:var(--enc-color-singer-2,#4fe3ff)}</style>'
		),
		message: /span\.sc "T" shows a singer colour with no name beside it/
	},
	// #2203: a song title in the same row is not the person's name; the name starts with the bubble's initial.
	{
		check: 'colour-name',
		html: page(
			'<div><b>Dancing Queen</b><span style="--c:var(--enc-color-singer-1);color:#ff7ac8"><i aria-hidden="true">T</i></span></div>'
		),
		message: /shows a singer colour with no name beside it/
	},
	{
		check: 'reduced-motion',
		html: page(
			'<p class="a">Hello</p>',
			'<style>@keyframes f{from{opacity:.5}to{opacity:1}} .a{animation:f 200ms both}</style>'
		),
		message: /f on p\.a runs 200 ms with reduced motion on/
	},
	{
		check: 'motion-budget',
		html: page(
			'<p class="a">Hello</p><p class="b" data-motion-exception="youre-up">Up</p>',
			'<style>@keyframes f{from{opacity:.5}to{opacity:1}} .a,.b{animation:f 600ms 2 both}</style>'
		),
		motion: true,
		message: /^f on p\.a runs 600 ms, over the 400 ms budget$/
	},
	{
		check: 'main-action',
		html: page('<div style="height:900px">Tall</div><button class="go">Start</button>'),
		opts: { mainAction: '.go' },
		message: /button\.go "Start" is outside the \d+ × \d+ viewport without scrolling/
	},
	{
		check: 'focus',
		html: page('<button style="outline:none">Add</button>', '<style>button:focus-visible{outline:none}</style>'),
		message: /button "Add" shows no focus ring/
	},
	{
		check: 'focus',
		html: page('<button>Add</button>', '<style>button:focus-visible{outline:2px solid transparent}</style>'),
		message: /button "Add" shows no focus ring/
	},
	{
		check: 'focus',
		html: page('<button>Add</button>', '<style>button,button:focus-visible{outline:3px solid #ffd84a}</style>'),
		message: /button "Add" shows no focus ring/
	},
	// G-02's code boxes: the input has no ring of its own, and the box being typed into must wear one.
	{ check: 'clean', html: otp('outline:3px solid #ffd84a') },
	{ check: 'focus', html: otp('outline:none'), message: /input "Room code" shows no focus ring/ },
	{
		check: 'focus',
		html: page(
			'<div style="display:flex;flex-direction:column-reverse"><button>Below</button><button>Above</button></div>'
		),
		message: /focus goes from button "Below" back to button "Above", against reading order/
	},
	// #2203: a diagonal jump back in a grid, wholly above and wholly left at once.
	{
		check: 'focus',
		html: page(
			'<div style="position:relative;height:160px"><button style="position:absolute;left:150px;top:100px">Late</button><button style="position:absolute;left:0;top:0">Early</button></div>'
		),
		message: /focus goes from button "Late" back to button "Early", against reading order/
	},
	// #2203: the walk reaches every stop, past the old 200-stop cap.
	{
		check: 'focus',
		html: page(
			Array.from({ length: 205 }, (_, i) => `<button>B${i}</button>`).join('') + '<button class="last">Last</button>',
			'<style>.last:focus-visible{outline:none}</style>'
		),
		message: /button "Last" shows no focus ring/
	},
	{
		check: 'focus',
		html: page('<button>Open</button><div role="dialog" aria-label="Line"><h2 tabindex="-1">The line</h2></div>'),
		message: /div "The line" is open but focus is on .*, not its title/
	},
	{
		check: 'copy',
		html: page('<p>The worker is busy</p><p>Welcome to Encore</p><button aria-label="Restart the machine">R</button>'),
		message: /"worker" in guest text|"Encore" in guest text|"machine" in aria-label/
	}
];
