# Forge Yard

The other kind of mobile game ad: an isometric idle yard where a little guy
with a cape runs errands. A conveyor feeds gems to a forge, the forge stamps
out swords onto a rack, you walk over the rack to hoist a wobbling stack above
your head, and you dump it on the counter for cash. Then you stand on a
`$20 ↑` pad until it turns green and everything gets faster.

It never ends. Every upgrade has another level, and when a yard is full you
move to a bigger workshop making a better product.

Open `forge-yard/index.html` in a browser, or serve the folder with any static
file server. No build step, no dependencies.

## How it plays

- **Walk** by holding and dragging anywhere — the joystick appears under your
  thumb and follows it. WASD or arrow keys on desktop.
- **Racks** fill on their own. Walk over one to pick goods up until you hit
  your carry limit, then walk to the counter to sell them.
- **Customers** queue outside the gate. Villagers order a few pieces; knights,
  merchants and nobles show up as you climb the tiers, ordering more and
  tipping up to 3.2×.
- **Pads** are the upgrades. Stand on one and it drains money into it until it
  is paid off. Progress is banked, so you can pay one off across several trips.
  **A pad's price only changes when you buy that pad** — nothing you do
  silently re-prices anything else.
- **Build sites** are the dashed plots. Each has a price fixed from the moment
  it appears. Only the next couple are offered at a time.
- **Milestones** roll forever — each is 2.15× the last and pays 25% of itself
  as a bonus.

Progress autosaves and reloads where you left off. "Start a new yard" on the
title card wipes it.

## The endless loop

| Pad | Base | Cost growth | Effect per level |
| --- | --- | --- | --- |
| CARRY | $20 | ×2.0 | +2 goods per trip |
| FORGE | $30 | ×2.0 | forges craft 10% faster |
| MINE | $25 | ×2.0 | gems arrive 10% faster |
| VALUE | $55 | ×2.0 | goods worth 12% more |
| BOOTS | $45 | ×2.4 | walk 5% faster, up to a cap |
| HIRE | $90 | ×2.3 | one more helper hauling for you |
| EXPAND | $300 | ×3.4 | yard grows 2 tiles a side |

A yard can only grow so far — `15 + 4 × tier` tiles a side. Once it is full,
the EXPAND pad becomes **NEW SHOP**: a fresh, bigger yard, a permanent ×3
multiplier, and a different product line. Swords → shields → axes → crowns →
staves, each with its own sprite, and the forges change colour with the tier
too. That is the endless outer loop, and it is what keeps a single yard from
inflating to something unplayable.

Costs are deliberately steeper than the multipliers they buy (×2.0 per level
against roughly ×1.35 for a full round of upgrades), so time-per-level grows
instead of collapsing. Without that the whole tree maxes out inside ten
minutes — an early build reached level 88 in one simulated hour.

## Notes

- Everything is drawn to a canvas with a hand-rolled isometric projection.
  Tiles are 64×41 diamonds: the width-to-height ratio is the sine of the
  camera's elevation, so that is a camera looking down at about 40°. `GY`
  stretches anything lying flat on the ground (shadows, belts, pads) and
  `Z_SCALE` foreshortens heights.
- Props are three-face boxes, painter-sorted back to front. The yard floor is
  baked into an offscreen canvas under a fixed pixel budget, repeated shapes
  (goods, fence pieces, barrels, crates, banners, torches, bushes) are
  pre-rasterised into sprites, and anything off-camera is culled before it
  reaches the draw list.
- All sound is synthesised with the Web Audio API. No image or audio files
  ship with the game apart from the two PWA icons.
- It is a PWA, so it installs to a home screen or a Mac dock: **Safari** File →
  Add to Dock; **Chrome** ⋮ → Cast, Save and Share → Install; **iOS** Share →
  "Add to Home Screen".
