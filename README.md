# Lantern Skies — Ring Run

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/liwenbinandliyaotin-wq/lantern-skies-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/liwenbinandliyaotin-wq/lantern-skies-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A dawn flight game in one static folder. You pilot a little lantern-lit
monoplane over a river valley — patchwork fields, a rooftop village with its
windows lit, a striped lighthouse, and a runway edged with festival lanterns.
Thread eight glowing rings in order as the crosswind rises and the hoops
narrow, mind your fuel and your airspeed, then bring her home: gentle, slow
and straight down the strip for the feather-landing bonus.

Everything is original and drawn in code: pseudo-3D canvas terrain, a
hand-built instrument panel (compass strip, speed and altitude tapes,
artificial horizon, valley minimap, target arrow), and synthesised WebAudio
engine, wind and ring chimes. No libraries, no assets, no network.

## How to play

- **↑ / ↓ or W / S** — climb and dive (slow flight stalls: nose down, power up)
- **← / → or A / D** — bank to turn; the mouse steers too
- **Shift / Ctrl or mouse wheel** — throttle; **B** air brake; watch the fuel
- **P** pause · **M** mute · **R** restart
- Fly through each golden ring in order; precision and near misses score.
  After the last ring, land on the lantern strip. Hard, fast or sideways
  arrivals end the flight in the valley.
- Add `?seed=N` for a different deterministic course.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Any static file server works too — `game/index.html` is the whole game.
Tests: `node --test tests/flight.test.mjs`. Hand-in bundle: `MAKEFUN_OUTPUT_DIR=out node main.ts`.

Built for the make.fun flight-game bounty — join in: https://make.fun/r/shfzq9y6
