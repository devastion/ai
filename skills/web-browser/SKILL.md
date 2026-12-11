---
name: web-browser
description: 'Drive a local Chrome over the DevTools protocol: open a page, run JavaScript in it and take screenshots. Use to check a web page or app the way a browser renders it, beyond what fetching its text shows. Not for web search or fetching page text: the pi-web-access tools do those.'
---

# web-browser

The scripts are in [scripts/](scripts/) and take no npm dependencies. Run them with plain `node` as `node <this skill's directory>/scripts/<name>`; the examples below write the path as `scripts/<name>`.
They drive one Chrome on the DevTools port (`BROWSER_DEBUG_PORT`, default 9222), headless unless started with
`--headed`. Its profile, state and screenshots live under `$TMPDIR/web-browser-skill`.

| Script                                 | Does                                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [start.js](scripts/start.js)           | Starts Chrome (`BROWSER_BIN`, or the macOS Chrome or Chromium app). `--headed` shows the window.      |
| [nav.js](scripts/nav.js)               | Opens a URL and waits for its load event.                                                             |
| [eval.js](scripts/eval.js)             | Runs a JavaScript expression in the page and prints the value (a string as is, other values as JSON). |
| [screenshot.js](scripts/screenshot.js) | Saves a PNG of the viewport and prints its path; `--full-page` captures the whole page.               |
| [stop.js](scripts/stop.js)             | Stops the Chrome that `start.js` started.                                                             |

1. Start: `node scripts/start.js`. Done when it prints `started on port …`. If it refuses because the port is in use,
   the browser is not this skill's: set `BROWSER_DEBUG_PORT` to another port, or ask the user before stopping theirs.
2. Open the page: `node scripts/nav.js https://example.com`. Done when it exits 0.
3. Read the page: `node scripts/eval.js 'document.title'` prints `Example Domain`. Done when the printed value is what
   you need. A thrown error exits 1 and prints the message.
4. See the page: `node scripts/screenshot.js` prints a PNG path. Open that file to check the layout. Done when the
   file exists.
5. Stop: `node scripts/stop.js`. Run it before the turn ends, so no Chrome is left behind. Done when it prints
   `stopped pid …`.
