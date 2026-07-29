# Gate Rush

The mini-game from those mobile game ads — the one that never appears in the
actual game. Drag to steer a crowd of soldiers down a lane, pick the gate that
multiplies them instead of the one that halves them, and hit the red squads
with more troops than they have.

Open `gate-rush/index.html` in a browser, or serve the folder with any static
file server. No build step, no dependencies.

## How it plays

- **Steer** by holding and dragging anywhere (arrow keys / A and D on desktop).
- **Gates** apply their operation to your army the moment you cross them:
  `×2`, `×3` and `+N` are green, `÷2` and `−N` are red. Sometimes both doors
  are bad and you pick the cheaper one.
- **Reds** cost you one soldier per enemy soldier. Dodge the blocks you can,
  fight through the walls you can't — if they outnumber you, the run is over.
- **Forts** span the whole lane every seventh row and cost their HP in troops
  to smash. Smashing one is worth a lot of score.
- **Coins** are pure score, placed just off the fastest line.

A bad gate never ends a run on its own: you always keep at least one soldier,
so there is always a way back. Only the reds and the forts can actually kill
you.

## Difficulty

Enemy counts and fort HP are scaled from a "threat" value that chases your
army size rather than matching it. It climbs slower than a `×2` streak, which
is what lets a good run snowball into thousands of soldiers, and it drops
quickly after a wipe, so a bad run stays recoverable. Anything you cannot
dodge — a full-width wall of reds, a fort — is sized off whichever is smaller,
your army or the threat, so it is always beatable at the moment it spawns.

## Install on your phone

It is a PWA, so it can be added to the home screen and launched fullscreen:

- **iOS (Safari):** open the page, tap Share, then "Add to Home Screen".
- **Android (Chrome):** open the page, tap the menu, then "Install app".

Your best score is kept in `localStorage`, and the sound toggle is remembered
between visits. All art is drawn to a canvas and all sound is synthesised with
the Web Audio API, so there are no image or audio files to load.
