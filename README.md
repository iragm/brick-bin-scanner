# Brick bin scanner

A web page for a phone that reads AprilTag labels on storage bins and shows what is in each bin. Load a BrickLink wanted list, or connect your BrickLink store's orders, walk the shelves, and tap each part as you pick it. Bins and lists are kept on the phone. Nothing leaves it unless you connect a server. Phones can clear site data (Safari does after 7 days unused, unless the page is added to the Home Screen), so export a backup now and then.

## Run it

Browsers only open the camera on HTTPS or localhost. Any static HTTPS host works (GitHub Pages: Settings › Pages › deploy from `main`, root). For a quick test over USB:

```
python3 -m http.server 8000
adb reverse tcp:8000 tcp:8000   # phone on USB with debugging on
```

Then open http://localhost:8000/ on the phone.

## Tabs

- **Scan** (default): point the camera at bins to see what is in them. Each tag is covered by a card the size of the tag showing the parts inside, so a whole shelf of tags stays readable. Close tags show more: up to four part pictures, then part numbers. Tap a card to edit the bin; a `+` card is a tag with nothing in it yet. Search finds a part by number or name and shows its bin, which is also how parts are put away.
- **Pick**: tap a part on a bin's card to mark it picked. A bin with more than four parts shows `+n`, which lists them all with ✕ for not there. Undo stays up for 6 seconds. A bin goes green only when every part in it is picked. The bin icon discards a pick without sending anything. Parts with no bin show under the ⚠ button, with **Map all**. **Finish** opens the report.
- **Map**: when a list is opened and some of its parts have no bin, the scanner offers to map them. It shows one part at a time above the camera; tap **Map** on the bin it is in, and it moves to the next. **All colors** or **this color only**, **Skip**, a progress bar, and Undo after each one.
- **Labels**: tag size in mm, how many new labels, or a list of tags to reprint. Makes a PDF; print it at 100%.
- **Data**: open `.xml` or `.io` files, choose one or more lists, start a pick. Also exceptions, slotting, past reports, the BrickLink catalog, backup, and an optional server (below).

Closing and reopening the page goes back to where you were, including a pick in progress.

## Lists from the computer

On the computer, open the file in the **Data** tab and press the phone icon next to the list. In Firefox, right-click **Phone link** and choose **Send Link to Device**. The whole list is in the link (after `#`, so it never reaches a server), and opening it on the phone adds it to the lists.

## Connect a server

Optional. A server can hand the scanner lists to pick and get the results back, so nobody moves files. The scanner knows nothing about BrickLink or any other site: anything that speaks the two calls below works, whether it reads BrickLink store orders, Brick Owl, or your own inventory. Everyone runs the same scanner code, and only the server differs.

**Data › Server**: the server's address and an optional token. Or give people a setup link, which asks before connecting:

```
https://<where the scanner is hosted>/#connect=<url-encoded server address>&token=<url-encoded token>
```

The part after `#` never leaves the phone. Setup and import links are ignored inside a frame. GitHub Pages sites of one account share storage, so host the scanner where no untrusted page shares its origin.

### Contract, version 1

The address is a base URL, such as `https://picks.example.workers.dev` or `https://example.com/scanner`. It must be `https://`, except `http://localhost` for testing. Every request carries `Authorization: Bearer <token>` if a token is set. The server must allow cross-origin requests (`Access-Control-Allow-Origin`, and answer the `OPTIONS` preflight for `Authorization, Content-Type`), because the scanner runs in a browser on another origin.

**`GET {base}/lists`**: what to pick now.

```json
{ "v": 1, "lists": [
  { "ref": "order-1234", "name": "Order 1234 · Sam",
    "items": [ { "type": "P", "id": "3001", "color": 5, "qty": 4 } ] }
] }
```

- `ref`: your ID for the list, unique and stable. It comes back in the results.
- `type`: BrickLink item type letter (P, M, S, G, B, C, I, O); default P.
- `id`: BrickLink item number. `color`: BrickLink color ID, 0 for none. `qty`: whole number, at least 1.
- `cond`: optional, `N` or `U` for new or used. Shown on the cards, and lines that differ only by condition stay separate.
- A bare array of lists also works. Lists without a `ref` or items are skipped.

The scanner asks when it starts, when it comes back online, when the Data tab is opened (at most every 30 seconds) and on the refresh button. A list the server stops sending disappears from the phone, unless a pick is using it. So stop sending a list once its results arrive.

**`POST {base}/results`**: sent once for each server list when a pick is finished.

```json
{ "v": 1, "ref": "order-1234", "name": "Order 1234 · Sam",
  "started": "2026-12-20T14:02:11.000Z", "finished": "2026-12-20T14:09:40.000Z",
  "items": [ { "type": "P", "id": "3001", "color": 5, "qty": 4, "status": "picked", "bin": 31 } ] }
```

- `status`: `picked` or `missing`. `bin`: the tag number it was in, or `null`. `cond` is sent back if the list had it.
- Any 2xx means received. Anything else, or no reply, keeps it queued on the phone and it is sent again later, so the same `ref` can arrive more than once: treat a repeat as an update.
- 401 or 403 shows "Token refused". Any other 4xx means the server will never take it: the scanner shows the server's `error` text and drops it, so one bad result can't block the rest. A JSON `{"error": "..."}` body on any failure is shown on the phone as is.
- Results go only to the server that was connected when the pick finished.

What the server does with results is up to it: mark an order ready to ship, update stock, email someone.

### Example

[`examples/server.js`](examples/server.js) is a complete server in about 60 lines of Node with no packages. It serves two demo lists and prints the results. It is meant as a starting point to copy:

```
TOKEN=secret node examples/server.js
```

Then **Data › Server**: `http://localhost:8787`, token `secret`.

### BrickLink store orders

[`bricklink-worker/`](bricklink-worker/README.md) is a ready-made server for BrickLink store orders: a Cloudflare Worker with a Deploy to Cloudflare button, a setup page that connects a phone in one tap, and step-by-step instructions for non-technical sellers. BrickLink's API refuses calls from browsers and its keys must stay off the page, which is why a server sits in the middle. BrickLink tokens can be set to work from any IP address, so no static IP is needed, and Cloudflare's free plan is plenty for one store.

## Files it reads

| File | Notes |
|---|---|
| BrickLink wanted list XML | Also Studio's BrickLink XML export. The most reliable input. |
| Studio `.io` | Read from the model inside. LDraw colors are matched to BrickLink colors from a built-in table; any color not in it shows in Exceptions. |
| BrickLink catalog download | Optional. Parts and Colors, tab-delimited or XML, from bricklink.com/catalogDownload.asp. Its names replace the built-in ones, and it adds minifigs, sets and all color names. |

About 70,000 part names with BrickLink numbers ship with the app (`parts.json.gz`, from [Rebrickable](https://rebrickable.com/downloads/)), so search by name works without any setup. `python3 make_parts.py` rebuilds it.

Search ignores the order of sizes: `1x4x3`, `1x3x4` and `3 x 4 x 1` find the same parts.

## Files it writes

- **XML**: the missing parts as a BrickLink wanted list.
- **CSV**: the missing parts as type, part, name, color ID, color and quantity.
- **Filled XML** (download button in the report): each original list with `QTYFILLED` set to what was picked, for updating the wanted list on BrickLink.
- **Backup**: everything, as one JSON file. Restore replaces everything.

## Bins and parts

A bin's tag number is its name. A bin can hold any mix of parts and colors; a part in a bin covers all colors unless colors are chosen. Each part and color lives in one bin. A color set on one bin takes priority over "all colors" on another, and assigning a part that is already elsewhere moves it (with undo).

The label printer hands out tag numbers, so print new labels on one device only. AprilTag 36h11 has 587 tags (0 to 586). New labels start at 27, after the test sheet.

## Development

| File | Purpose |
|---|---|
| `index.html` | Built app, self-contained apart from web fonts and part pictures |
| `src/app.html`, `src/app.js` | App page and logic |
| `src/core.js` | Parsing, search, label PDF; tested by `node test/core.test.js` |
| `src/tags36h11.json` | All 587 tag bitmaps |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | Offline use and install |
| `tagtest.html`, `src/tagtest.html` | The original camera test |
| `examples/server.js` | Smallest server for **Connect a server** |
| `parts.json.gz`, `make_parts.py` | Built-in part names and the script that makes them |
| `bricklink-worker/` | BrickLink store orders server (Cloudflare Worker) |
| `make_tags.py` | Makes the test tag PDF and `src/bits.json` |
| `vendor/` | Prebuilt AprilTag WebAssembly detector and its licenses |

Edit files in `src/`, then run `python3 build.py`.

## Known so far

- 720p at 30 fps read tags well in testing.
- Part pictures come from BrickLink's image server, then Rebrickable's renders if BrickLink has none. Pictures are kept for offline use once seen.
- Each missing part in the report links to its BrickLink price guide.
- The official BrickLink API has no wanted list endpoint, so wanted lists move as XML files.

## Credits

Part names: [Rebrickable](https://rebrickable.com/downloads/) downloads, through [rb.db](https://github.com/ojuuji/rb.db).

Detector: [AprilTag](https://github.com/AprilRobotics/apriltag) (BSD 2-Clause), through [apriltag-js-standalone](https://github.com/conix-center/apriltag-js-standalone) (BSD 3-Clause).
