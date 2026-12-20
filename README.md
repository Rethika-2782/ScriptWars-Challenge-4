# LogStream 50K (Lite) — Zero-Jank Virtualized Terminal

A pure vanilla HTML, CSS and JavaScript log inspector. It renders 50,000 initial server logs plus 25 streamed logs per second while never putting more than 60 `.log-row` nodes in the DOM.

- Live demo: not deployed yet (static site, deploy-ready).
- Repository: https://github.com/Rethika-2782/ScriptWars-Challenge-4

## Run

Open `index.html` in any modern browser. No build step and no dependencies.

```
# optional local server
python3 -m http.server 8080
```

Then open http://localhost:8080.

## Controls

- Level chips (INFO / WARN / ERROR / DEBUG) — click to toggle a severity. Default: all on.
- Search box — live keyword search (case-insensitive). Toggle "Regex" for regular expressions.
- Prev / Next — jump the viewport to the previous or next matching row.
- Match status — shows "x / y" matches, or a regex error.
- Pause stream / Resume stream — stops or restarts the 25 logs/sec stream.
- Jump to latest — appears when you scroll up; pins back to the bottom.

## Data model

Each log is `{ id, ts, level, source, message }`. Levels are INFO, WARN, ERROR, DEBUG.

## Virtualization approach

`app.js` uses a fixed row height (`ROW_HEIGHT = 22`) and a spacer container:

- `#spacer` has `height = totalCount * ROW_HEIGHT`, so the scrollbar reflects the full list.
- `#rows` is translated with `transform: translateY(offsetY)` where `offsetY = start * ROW_HEIGHT`.
- `getVisibleRange(scrollTop, viewportHeight, rowHeight, totalCount, overscan)` (app.js) computes `start`, `end` and `offsetY`.
- Only rows `[start, end)` are created with `document.createElement` and inserted through a `DocumentFragment` via `replaceChildren`.
- `MAX_ROWS = 55` caps the slice even when the viewport is zoomed out, so `querySelectorAll('.log-row').length` stays at or below 60.

## Screenshots

![Desktop dashboard](docs/screenshot-desktop.jpg)
![Search matches](docs/screenshot-search.jpg)
![Filtered view](docs/screenshot-filter.jpg)
![Mobile view](docs/screenshot-mobile.jpg)

## README questions

### Question 01 — How do you update `.log-row` elements on scroll?

I re-render the visible slice on every scroll event (coalesced through `requestAnimationFrame` in `scheduleRender`). I do not keep a fixed pool: `render()` clears `#rows` with `replaceChildren(fragment)` and builds only rows `[start, end)`. Each row is a new `div.log-row` with its timestamp, level badge and message inserted as text nodes. Because `getVisibleRange` caps the slice at `MAX_ROWS = 55`, the number of `.log-row` nodes never exceeds 55, even with a very tall viewport (tested at 2000 px height → 55 nodes). The DOM count is shown live in the "DOM NODES" stat.

### Question 02 — User scroll up vs. auto-scroll, and Next Match scrollTop

- Auto-scroll only happens when `state.pinned` is true. A `scroll` listener sets `pinned = false` whenever `scrollTop + clientHeight < scrollHeight - 4`, and a `wheel` listener with `deltaY < 0` unpins immediately. Programmatic scrolls set `state.autoScrolling = true` first, and the scroll handler returns early while that flag is set, so the inspector never confuses its own scroll with the user's. The "Jump to latest" button re-pins and scrolls to the bottom.
- "Next Match" / "Previous Match" use `jumpToMatch(delta)`. Matches are indices into the filtered display list (`state.matches`). The target scrollTop is `matchIndex * ROW_HEIGHT`, centred in the viewport. When a level filter is active the display list is the filtered list, so the same index math applies — no separate code path. The virtual list always renders the filtered array, so the row position is always `index * ROW_HEIGHT`.

## Verification

Playwright (headless Chrome) drove the page with a 1280×800 viewport:

- Initial load: 50,000 logs rendered, DOM nodes = 39.
- After 1.5 s of streaming: 50,285 logs, DOM nodes = 39.
- Scroll to scrollTop 100000: DOM nodes = 39.
- Turn off INFO: filtered = 25,025, DOM nodes = 39.
- Search "timeout": 2,080 matches, "Next" advances 1 / 2080 → 2 / 2080.
- Invalid regex "[": shows "Bad regex: Invalid regular expression".
- Pause: total count freezes; Resume restarts streaming.
- Tall viewport (2000 px height): DOM nodes = 55 (still ≤ 60).
- Console errors: none.

## Limits

- Row height is fixed at 22 px; long messages are truncated with an ellipsis (full text is not expanded).
- Logs are kept in memory without a cap; extended runs grow the array.
- Optional items (regex is implemented; the Canvas error-rate sparkline is implemented) — both included.
- Not deployed to a live URL.
