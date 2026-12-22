# Red nightly on main: TV-08 measured the long word's rows before the stage folded them (Dec 22)

Blameless. No merge caused it: nothing since `896ab9f04` touches the TV stage. The race has been in the test since it measured the 64-letter rows (#5655, #5970).

## What was red

Nightly 51116026515 on `880ed58` failed `component/c11-engine.spec.ts:56`, "TV-08: the 40-character line is two rows; the 64-letter word is cut into rows that fit, never wrapped or clipped" (#6060):

```
Error: [{"left":0,"right":6,"sw":704,"cw":698},{"left":0,"right":6,"sw":704,"cw":698}]
```

Both rows were exactly 6 px over their 698 px box: the two 32-letter halves at the full lyric size.

## Cause

The stage folds its rows from a ResizeObserver in the frame after a line change. For this line, the fold steps it down to the dim size (`data-step="dim"`), where both rows fit.

The test seeks to 19.2 s, checks the row count and that the line is not `wrap`, then measures. Both checks pass before the fold runs, so neither waits for it. On a slow runner the measure can land after the DOM update and before the fold's frame.

On main `a3480f0`, a read in that gap gives the CI numbers exactly. Two frames later the rows fit:

```
mid:   {"step":null,"rows":[[704,698],[704,698]]}
later: {"step":"dim","rows":[[448,448],[448,448]]}
```

The unfolded state is never painted, because the observer runs before paint. The spec passed 10 of 10 as it stands on an idle host.

The T-04 §3 test in the same file already waits for this fold and reads again until it fits (#5654). TV-08 didn't.

## Fix

TV-08 reads the rows until no text is past its box, for up to 1 s. A real clip stays cut and still fails, with the rows in the message. The not-`wrap` check moved after the fit, so it now checks the folded line. With the fix the spec passed 10 of 10 in docker.

## What would have caught it

- When a test measures layout right after changing the content, it should wait for whatever the screen does in the next frame (here, the observer's fold). A check that passes at once, like "not `wrap`", is no such wait.
- When one test in a file learns a wait (#5654), check the file's other tests that read the same thing.
