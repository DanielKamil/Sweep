# Forge Yard

The other kind of mobile game ad: an isometric idle yard where a little guy
with a cape runs errands. A conveyor feeds gems to a forge, the forge stamps
out swords onto a rack, you walk over the rack to hoist a wobbling stack above
your head, and you dump it on the counter for cash. Then you stand on a
`$20 ↑` pad until it turns green and everything gets faster.

It never ends. Every upgrade has another level, every level costs a fixed
multiple of the last, and the yard itself keeps growing.

Open `forge-yard/index.html` in a browser, or serve the folder with any static
file server. No build step, no dependencies.

## How it plays

- **Walk** by holding and dragging anywhere — the joystick appears under your
  thumb and follows it. WASD or arrow keys on desktop.
- **Racks** fill on their own. Walk over one to pick swords up until you hit
  your carry limit, then walk to the counter to sell them.
- **Customers** queue outside the gate with an order bubble; completing one
  pays a bonus on top of the per-sword price.
- **Pads** are the upgrades. Stand on one and it drains money into it until it
  is paid off. Progress is banked, so you can pay one off across several trips.
- **Build sites** are the dashed plots. Standing on one buys another forge,
  rack and conveyor spur. Only the next couple are offered at a time, so the
  yard fills up in an orderly way instead of sprouting markers everywhere.
- **Milestones** roll forever — each is 2.15× the last and pays 25% of itself
  as a bonus. The HUD tracks the next one.

Progress saves automatically and reloads where you left off. "Start a new
yard" on the title card wipes it.

## The endless upgrades

| Pad | Base | Cost growth | Effect per level |
| --- | --- | --- | --- |
| CARRY | $20 | ×1.5 | +2 swords per trip |
| FORGE | $30 | ×1.5 | forges craft 18% faster |
| MINE | $25 | ×1.5 | gems arrive 18% faster |
| VALUE | $55 | ×1.5 | swords worth 25% more (and they change metal every 3 levels) |
| BOOTS | $45 | ×1.6 | walk 7% faster, up to a cap |
| HIRE | $90 | ×1.75 | one more helper hauling rack → counter for you |
| EXPAND | $260 | ×2.2 | yard grows by 2 tiles a side, unlocks plots, swords worth 60% more |

Helpers are what break the ceiling: you can only carry so fast yourself, so
past a certain point the yard runs on hired hands while you shop for upgrades.
Expanding is the headline purchase — a bigger yard means more build sites
(they grow roughly quadratically), and the camera zooms out to fit.

A representative run: yard 9×9 with one forge at the start, 13 forges and
seven helpers on a 23×23 yard about ten minutes later, with swords worth $640
each instead of $5.

## Notes

- Everything is drawn to a canvas with a hand-rolled isometric projection.
  Tiles are 64×41 diamonds: the width-to-height ratio is the sine of the
  camera's elevation, so that is a camera looking down at about 40°. Two
  constants keep the art honest at that angle — `GY` stretches anything lying
  flat on the ground (shadows, belts, upgrade pads) and `Z_SCALE` foreshortens
  heights, since a higher camera sees less of an object's height.
- Props are three-face boxes and the scene is painter-sorted back to front
  each frame. The yard floor is baked into an offscreen canvas (under a fixed
  pixel budget, so a huge yard cannot turn into a huge texture), repeated
  shapes are pre-rasterised into sprites, and anything off-camera is culled
  before it reaches the draw list. A fresh yard costs about 200 draw calls a
  frame; a 23×23 yard with 13 forges costs about 480.
- All sound is synthesised with the Web Audio API. No image or audio files
  ship with the game apart from the two PWA icons.
- It is a PWA, so it installs to a home screen: **iOS (Safari)** Share → "Add
  to Home Screen"; **Android (Chrome)** menu → "Install app".
