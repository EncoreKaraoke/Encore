# Phone faces (ENC-DS-004, DS-19)

| File | Face | Source | Licence |
|---|---|---|---|
| `asap-condensed-700.woff2` | Asap Condensed Bold | `google/fonts` `ofl/asapcondensed/AsapCondensed-Bold.ttf` | SIL OFL 1.1, `OFL-asap-condensed.txt` |
| `inter-400.woff2` | Inter 400 | `google/fonts` `ofl/inter/Inter[opsz,wght].ttf`, instanced at wght 400, opsz 14 | SIL OFL 1.1, `OFL-inter.txt` |
| `inter-600.woff2` | Inter 600 | the same, at wght 600, opsz 14 | SIL OFL 1.1, `OFL-inter.txt` |

Neither font declares a Reserved Font Name, so the subset files keep their names. The OFL allows bundling and
redistributing them with software, modified or not, as long as the licence travels with them and the fonts are not
sold alone.

Subset with fontTools 4.69 to Latin, Latin Extended-A/B, dashes, quotes, bullet, ellipsis and the euro sign, the same
`unicode-range` as `src/lib/design/fonts.css`:

```sh
fonttools varLib.instancer Inter.ttf wght=400 opsz=14 -o inter-400.ttf   # and wght=600
fonttools subset <face>.ttf --flavor=woff2 --no-hinting --desubroutinize \
  --unicodes='U+0000-024F,U+2013-2014,U+2018-201F,U+2022,U+2026,U+20AC' \
  --layout-features='kern,liga,calt,ccmp,locl,mark,mkmk,tnum' --name-IDs='0,1,2,3,4,5,6,13,14'
```

`tnum` keeps the tabular figures that `font-variant-numeric: tabular-nums` asks for (#3729). Inter's default digits
are proportional, so without it a clock such as the TV's elapsed time changes width every second. It adds glyphs only:
each face's cmap, default advances and hhea metrics are unchanged, so the fallback overrides below still hold.

The fallback overrides in `fonts.css` come from the hhea metrics of each face and its total advance over the
strings in `src/lib/copy/en.ts`, against Liberation Sans (Arial's metric twin), Bold for the 600 and 700 faces. Rebuild both if a face changes. The three files must stay at
90 KB or less in total (`tests/unit/design/fonts.test.ts`).

**One modification.** After subsetting, Asap Condensed Bold's space and no-break space were widened from 137 to 210
units per 1000 em. At 137, two-word sign text read as one word ("Server admin", "Ready tonight"). Every other glyph
and table is unchanged. The font declares no Reserved Font Name (its copyright line and name table name none), so the
modified file keeps the name "Asap Condensed", as the OFL allows. With fontTools:

```py
f = TTFont('asap-condensed-700.woff2')
for cp in (0x20, 0xA0):
    g = f.getBestCmap()[cp]
    f['hmtx'][g] = (210, f['hmtx'][g][1])
f.flavor = 'woff2'
f.save('asap-condensed-700.woff2')
```

The wider space adds 2.96 % to the face's total advance over `en.ts`'s strings, so the sign fallback's `size-adjust`
went from 74.06 % to 76.25 %, and its ascent and descent overrides were divided by the same factor.
