# Romanization bench

How often Encore's romanized line (the TV's display reading, `romanize.build_romanizer`) matches what fans write,
line for line. It's the check behind proposal 46's accuracy bars (#1479): Japanese at least 85% exact, Korean at
least 80%.

## Run it

From `worker/` in the worker image (the `romanize` extra must be installed):

```sh
python ../docs/benchmarks/romanization/score.py fetch            # once, needs the network
python ../docs/benchmarks/romanization/score.py score            # offline
python ../docs/benchmarks/romanization/score.py score --misses 20 # plus the nearest misses per language
```

`fetch` downloads the sheets into `$ENCORE_BENCH_ROOT/romanization` (default `~/encore-bench/romanization`), at
about one request a second. **The sheets never go in the repo:** they're other people's lyrics. The repo holds
only `pairs.json`, which pins each song to two [LRCLIB](https://lrclib.net) sheet ids: a synced sheet in the native
script, and an all-Latin synced sheet of the same recording written by a fan.

## What counts

- **Segments, not single lines.** Two sheets rarely break a verse at the same places. A segment is the native
  lines between two timestamps both sheets share (within 0.6 s), against the fan lines in the same span, each
  side joined.
- **Dropped before scoring:** a second line on the same timestamp (a translation riding under the lyric, #1582),
  bracketed ad-libs and speaker tags (`(hey)`, `[Daesung]`), credit lines (any line with a colon), and segments
  with no CJK or Hangul letter.
- **Exact** means equal after `normalize`: letters only, lowercased, word breaks ignored. For Japanese it also
  folds the spellings fans write interchangeably: long vowels (`ou`/`o`, `aa`/`a` …), `tch`/`cch`, `dzu`/`zu`, and
  the particles は/を/へ as `wa`/`o`/`e`. Korean is not folded.
- **A pair is excluded by rule, not by eye,** when its paired segments' median similarity is under 0.5 or it pairs
  fewer than 10 segments. That catches an English version or a sheet timed to a different cut.

## Results (December 2026)

| | Main (`9a5c2bf9`) | With #1479's loanword and 何 readings |
| --- | --- | --- |
| Japanese, 8 songs | 298/350 (85.1%) | 310/350 (88.6%) |
| Korean, 7 songs | 100/286 (35.0%) | 100/286 (35.0%) |

7 of the 22 pinned pairs are excluded by the rule (2 Japanese, 5 Korean).

**Korean is below its bar because the fan sheets aren't Revised Romanization.** Most of them transliterate the
spelling letter by letter rather than the sound, so they write `butakhae`, `dului`, `eobsi` and `jug-yeojujanh-a`
where RR, Encore's reading by the owner's ruling (proposal 46, option D), writes `butakae`, `durui`, `eopsi` and
`jugyeojujana`. Matching those sheets would mean dropping RR, so this bench can't measure the Korean bar as
written.
