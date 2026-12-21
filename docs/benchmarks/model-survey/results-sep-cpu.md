# sep-cpu: a lighter CPU separator against htdemucs, on the 8-core reading box

## The key-result reading on 8 cores, 16 GB (Dec 21)

The 3 fixed songs, each picked alone through core and one warm CPU worker held to `--cpus=8 -m 16g` on the 32-core
aarch64 host, main `1b05c4e1`, every setting auto. The box picks whisper `base` (Cohere at 2 jobs needs 39 GiB) and
finds no provider lyrics for these local files, so each song is transcribed. Load at the pick 10.1-14.3.

| song | length | pick-to-ready | × length | separate | transcribe | time_text |
| --- | --- | --- | --- | --- | --- | --- |
| Chosen | 230 s | 113.5 s | 0.494 | 61.1 s | 22.3 s | 26.7 s |
| Fly Away | 194 s | 98.7 s | 0.509 | 53.0 s | 19.2 s | 23.6 s |
| MAYDAY | 248 s | 124.6 s | 0.502 | 67.4 s | 28.6 s | 25.2 s |
| **median** | | | **0.502** | | | |

Separation is 54% of each song's time, so it is the lever for the ≤0.5× target; the reading sits on the line now.
