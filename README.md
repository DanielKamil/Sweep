# Interval Beep

A simple installable web app that beeps on a repeating interval you choose.

## Use it

Open `index.html` in a browser (or serve the folder with any static file
server), set the interval and unit, and tap **Start**. Tap **Test beep** to
hear a beep immediately.

## Install on your phone

The app is a Progressive Web App (PWA), so it can be added to your home
screen and launched like a native app:

- **iOS (Safari):** open the page, tap Share, then "Add to Home Screen".
- **Android (Chrome):** open the page, tap the menu, then "Add to Home
  screen" / "Install app".

## Notes

- Beeps are generated with the Web Audio API, so no audio files are needed.
- The device will vibrate on each beep if the browser supports it.
- While running, the app requests a screen wake lock (where supported) to
  help keep timers accurate; browsers still throttle or pause background
  tabs, so for best results keep the app open and the screen on.
- Your interval settings are remembered between visits.

## Also in this repo

- [`gate-rush/`](gate-rush/) — Gate Rush, the crowd-through-multiplier-gates
  mini-game from mobile game ads. Another dependency-free PWA.
