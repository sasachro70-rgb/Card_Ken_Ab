---
name: card-ken-ab
description: Use when changing, fixing, testing or publishing Card_Ken_Ab, the Thai web app that calculates profit and loss on Pokémon card packs with live TCGdex prices (แอปคำนวณกำไรขาดทุนการ์ดโปเกมอน), or when the user asks how it works.
---

# Card_Ken_Ab

Static web app in Thai: packs bought, cards pulled, live market value, profit or loss, and which cards or sets are rising. No build step, no API key, no server. It is its own project and shares nothing with the Pasathai site.

## Files

- `index.html`, `style.css` – page and look (light and dark)
- `core.js` – all calculations and the saved data's shape; no DOM, tested by `core.test.js`
- `api.js` – TCGdex (cards, sets, prices) and exchange rates (Frankfurter, then open.er-api.com)
- `ui.js` – the page: tabs การ์ด, แพ็ค, ราคากำลังขึ้น
- `manifest.webmanifest`, `icon.png` – add to a phone's home screen

If the files are not in the working folder, find the user's `Card_Ken_Ab` GitHub repository. If there is none, start from the copy in this skill's `app/` folder when it exists.

## Rules that are easy to break

- Cardmarket prices are EUR, TCGplayer USD. A price of 0 means no data. Cardmarket's `-holo` fields are the foil or reverse printing; the plain fields are the card's ordinary printing, even for holo-only cards.
- The default currency is SEK, at the user's request; THB, EUR and USD can be chosen.
- Price per copy: sold price, then the user's own price, then the market price.
- Trend is Cardmarket `trend` against `avg7` or `avg30`; under 2% counts as steady. It describes the past and is not a forecast; keep the wording that way.
- Cards without a price or an exchange rate are reported as not counted, never silently counted as 0.
- A failed refresh keeps the last known price.
- TCG Pocket cards are filtered out: they do not come from real packs.
- TCGdex has no sealed pack prices, so the user types those.
- User data is in localStorage under `Card_Ken_Ab.v1`. Everything loaded passes `normalize()`: add each new field there or it is lost on reload.
- Escape every value from the network or storage with `esc()`.

## Check and publish

Run `npm test`, then try the page in a browser at phone and desktop width. GitHub Pages serves the repository root of the default branch.
