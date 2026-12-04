# Reaction glyphs

`clap.svg`, `heart.svg`, `fire.svg` and `sparkles.svg`, and `more/raise.svg`, are Noto Emoji artwork,
Copyright Google LLC (https://github.com/googlefonts/noto-emoji), used unmodified under the Apache
License, Version 2.0, a copy of which is in `LICENSE` beside them. The Noto Emoji README puts "tools and
most image resources" under Apache 2.0 (the fonts are under the SIL OFL, which does not apply here).
Extracted from the `@iconify-json/noto` package (1.2.10 for `sparkles` and `raise`), which redistributes
the same SVGs under Apache-2.0.

The old screens draw D-06's five kinds with them: Clap `clap`, Love `heart`, On fire `fire`, Star
`sparkles`, Again! `raise`. They are bundled rather than typed as emoji so a TV with no colour-emoji font
(a bare Linux kiosk) still draws them, and so every phone and TV draws the same pictures. The tray's four
in this folder ship with the page; `more/` loads on first use (`ui/ReactionGlyph.svelte`).
