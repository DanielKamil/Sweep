# Forge Yard

The other kind of mobile game ad: an isometric idle yard where a little guy
with a cape runs errands. A conveyor feeds gems to a forge, the forge stamps
out swords onto a rack, you walk over the rack to hoist a wobbling stack above
your head, and you dump it on the counter for cash. Then you stand on a
`$20 ↑` pad until it turns green and everything gets faster.

Open `forge-yard/index.html` in a browser, or serve the folder with any static
file server. No build step, no dependencies.

## How it plays

- **Walk** by holding and dragging anywhere — the joystick appears under your
  thumb and follows it. WASD or arrow keys on desktop.
- **The rack** fills up on its own. Walk over it to pick swords up, one hop at
  a time, until you hit your carry limit.
- **The counter** sells whatever you drop, at $5 a sword. Customers queue
  outside the gate with an order bubble; filling one pays a bonus on top.
- **Pads** are the upgrades. Stand on one and it drains money into it until it
  is paid off. Money already sunk into a pad stays there, so you can pay one
  off across several trips.
- **The mine** on the far side feeds both forges through the belt. Faster mine,
  faster forge, bigger arms — the yard ends up running itself while you
  sprint between the rack and the counter.

The run has a finish line: earn **$700** and the yard is considered built. You
can keep playing after that.

## The upgrade tree

| Pad | Levels | Effect |
| --- | --- | --- |
| CARRY | $20 → $50 → $110 | +2 swords per trip (starts at 4) |
| FORGE | $30 → $75 → $160 | forges craft 28% faster |
| MINE | $25 → $65 → $140 | gems arrive 28% faster |
| 2ND FORGE | $150 | unlocks a second forge, rack and belt |
| CANNONS | $260 | pure decoration, and worth it |

## Notes

- Everything is drawn to a canvas with a hand-rolled isometric projection —
  tiles are 64×32 diamonds, props are three-face boxes, and the whole scene is
  painter-sorted back to front each frame.
- All sound is synthesised with the Web Audio API. No image or audio files
  ship with the game apart from the two PWA icons.
- It is a PWA, so it installs to a home screen: **iOS (Safari)** Share → "Add
  to Home Screen"; **Android (Chrome)** menu → "Install app".
