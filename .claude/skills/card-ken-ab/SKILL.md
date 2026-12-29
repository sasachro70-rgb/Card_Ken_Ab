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
- `scan.js` – photo mode: asks `look.js` first, then reads number and name (Tesseract in `vendor/`)
- `look.js`, `look/` – recognises a card by its picture alone, in a Web Worker; `look/build.py` remakes the list of known cards and `look/packs.py` the pack chooser's pictures and `look/reprints.py` the cards that share a picture (run all three, in that order, when new sets are out)
- `i18n.js` – Swedish translations keyed by the Thai text; `keys.js` lists every text for `i18n.test.js`
- `ui.js` – the page: tabs การ์ด, แพ็ค, ถ่ายรูป, ราคากำลังขึ้น
- `profiles.js` – several people on one device, fully separate data; the first profile uses the original storage keys
- `drive.js`, `sync.js`, `config.js` – Google Drive: sign-in and files, the three-way merge (tested by `sync.test.js`), and the public OAuth Client ID
- `offline.js` – `npm run offline` makes the single-file computer version (no photo mode)
- `manifest.webmanifest`, `icon.png` – add to a phone's home screen

If the files are not in the working folder, find the user's `Card_Ken_Ab` GitHub repository.

## Rules that are easy to break

- Cardmarket prices are EUR, TCGplayer USD. A price of 0 means no data. Cardmarket's `-holo` fields are the foil or reverse printing; the plain fields are the card's ordinary printing, even for holo-only cards.
- The default currency is SEK, at the user's request; THB, EUR and USD can be chosen.
- Price per copy: sold price, then the user's own price, then the market price.
- Trend is Cardmarket `trend` against `avg7` or `avg30`; under 2% counts as steady. It describes the past and is not a forecast; keep the wording that way.
- Cards without a price or an exchange rate are reported as not counted, never silently counted as 0.
- A failed refresh keeps the last known price.
- TCG Pocket cards are filtered out: they do not come from real packs.
- The pack chooser shows set logos, or a card of the set, or the set code: TCGdex has no photos of sealed packs. The hidden `<select>` holds the value; call `paintPick()` after setting it in code.
- Several cards in one photo: `survey()` (shared by up to four workers) and `page()` in `look.js` find the cards, `shootMany()` in `ui.js` lists them. An uncertain card stays unpicked, or is marked as a guess when two certain cards of the page share its set (`neighbours()`); only picked cards are saved.
- News tab: `.github/workflows/news.yml` runs `news/fetch.js` twice a day and commits `news/news.json` to `main` (so `git pull` before working). `news/picks.json` holds hand-written Thai summaries (check each source first; `sure: false` marks reports), and the yearly outlook is text in `index.html`. The app reads both files from raw.githubusercontent.com.
- Card lists: TCGdex is not complete. `look/extra.py` compares every set with the official Japanese card search, adds what is missing (`look/extra.json`) and records which sets are still short; the app shows that. Never tell the user that a set is complete unless its total was checked against a source. Thai sets: most have no list anywhere we can read.
- 30th Celebration is 199 cards in three TCGdex sets (`30th`, `30th-c`, `mee` 009–016); `FAMILY` in `core.js` joins them. `look/reprints.py` lends pictures to cards without their own, and links Japanese MEGA cards to the English card with the same picture.
- Shop prices: `news/shop.js` (same workflow as the news) reads singles.aquitaz.se. Asking prices, shown apart from market prices and never used by themselves.
- McDonald's and similar sets reuse older pictures, so a photo alone would give the original and its price: `settle()` asks for the printed number, and the person picks when it cannot be read. Sets TCGdex lacks are in `EXTRA` in `core.js`, without live prices; remove one there once TCGdex has it, and keep its cards working (their ids are saved in people's data).
- TCGdex has no sealed pack prices, so the user types those.
- Page text is written in Thai inside `t('…')` or T`…`; add the Swedish line to `i18n.js` too, or `npm test` fails.
- Google Drive: scope `drive.file` only; one JSON file per profile; tokens last about an hour, so the person presses the button again. Never put a client secret in the repository. Price refreshes are not edits (`sync.js` skips them), and a failed or unreadable download must never overwrite either side. Profile names travel in the file name (`settleName` in `profiles.js`); `compare()` in `ui.js` offers profiles that exist only here or only in Drive, and never adds or merges one without the person ticking it.
- Photo mode: the photo never leaves the device. A card opens by itself only when the match is clear (`settle()` in `core.js`); otherwise the person picks. Cards newer than the last `look/build.py` run, and cards without a TCGdex picture, are found only by their printed text. Some TCGdex cards, such as trainer galleries, have no picture and need the number typed. It needs http(s), not file://.
- User data is in localStorage under `Card_Ken_Ab.v1` for the first profile and `Card_Ken_Ab.v1.<id>` for the others. Everything loaded passes `normalize()`: add each new field there or it is lost on reload.
- Escape every value from the network or storage with `esc()`.

## Check and publish

Run `npm run stamp` after every change (it versions the file addresses so browsers do not mix old and new files; `npm test` fails if it was forgotten), then `npm test`, then try the page in a browser at phone and desktop width. GitHub Pages serves the repository root of the default branch.
