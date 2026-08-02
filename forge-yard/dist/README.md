# Prebuilt downloads

Both are built from the sources in the parent folder; nothing here is edited
by hand.

- **`ForgeYard-mac.zip`** — a macOS app bundle. Unzip, drag `Forge Yard.app`
  to Applications, double-click. Opens in a chromeless Chrome window if Chrome
  is installed, otherwise the default browser. Everything is inside the
  bundle, so it runs offline.

  It is unsigned, so the first launch may be blocked by Gatekeeper. Either
  right-click the app and choose **Open**, or run:

      xattr -dr com.apple.quarantine "/Applications/Forge Yard.app"

- **`forge-yard.html`** — the entire game as one self-contained file. Save it
  and double-click; no security prompt, no server, no network.

To rebuild: inline `style.css` and `game.js` into `index.html`, drop the
service-worker registration, and keep the output pure ASCII (the page cannot
rely on a charset declaration when embedded elsewhere).
