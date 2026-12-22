# Brick bin scanner

A web page for your phone. Stick a printed tag on each storage bin, point the camera at a shelf, and each tag shows what's in that bin. Open a BrickLink wanted list or a Studio file, then tap parts as you pick them.

**Open it:** https://iragm.github.io/brick-bin-scanner/

Everything stays on the phone. Add the page to your Home Screen, or Safari clears it after 7 days unused. Back up now and then under **Data › Backup**.

## Getting started

1. **Labels**: print tags at 100% scale. 40 mm is the default; 50 mm reads from farther away.
2. **Scan**: tap a tag with nothing in it yet (it shows **+**) and add the parts in that bin. Or tap **Bricks**, **Technic** or **Minifig** above the camera (also under **Data**) to walk through the 300 most common parts of that kind, one at a time. **Skip** the ones you don't have.
3. **Data**: open a `.xml` wanted list or a Studio `.io` file. Parts with no bin get offered for mapping.
4. **Pick**: tap a part on a bin to mark it picked. The arrow leads to the nearest bin with parts left. It works once the camera has seen that bin's tag in the same view as its neighbors, and it relearns bins you move. **Finish** gives a report and exports what was missing, as a BrickLink wanted list (BL) or a Pick a Brick upload (PAB). On BrickLink, paste the list under **Upload › BrickLink XML format**.

To put parts away, search for them in **Scan**. Their bins light up; tap each one as you go.

To send a list from the computer to the phone, open it in **Data** on the computer and tap the phone icon next to it.

Only one tab can have the scanner open at a time.

## BrickLink store orders

Your open orders can show up as lists to pick. It runs on your own free Cloudflare account. Setup steps are in the scanner under **Data › Server › BrickLink store orders**.

## Your own server

A server can hand the scanner lists to pick and get the results back. Connect it under **Data › Server**, or with a setup link, which asks before connecting:

```
https://iragm.github.io/brick-bin-scanner/#connect=<url-encoded server address>&token=<url-encoded token>
```

The server address is a base URL. It must be `https://`, except `http://localhost` for testing. Every request carries `Authorization: Bearer <token>` if a token is set. The server must allow cross-origin requests, including the `OPTIONS` preflight for `Authorization, Content-Type`.

**`GET {base}/lists`**: what to pick now.

```json
{ "v": 1, "more": 0, "lists": [
  { "ref": "order-1234", "name": "Order 1234 · Sam",
    "items": [ { "type": "P", "id": "3001", "color": 5, "qty": 4, "cond": "N" } ] }
] }
```

- `ref`: your ID for the list, unique and stable. It comes back with the results.
- `type`: BrickLink item type (P, M, S, G, B, C, I, O), default P. `id`: BrickLink item number. `color`: BrickLink color ID, 0 for none. `qty`: at least 1. `cond`: optional, `N` or `U`.
- `more`: optional, lists not sent yet. The phone says to refresh again.
- A list the server stops sending disappears from the phone, unless a pick is using it.

**`POST {base}/results`**: sent once for each list when a pick finishes.

```json
{ "v": 1, "ref": "order-1234", "name": "Order 1234 · Sam",
  "started": "2026-12-20T14:02:11.000Z", "finished": "2026-12-20T14:09:40.000Z",
  "items": [ { "type": "P", "id": "3001", "color": 5, "qty": 4, "status": "picked", "bin": 31,
                "name": "Brick 2 x 4", "colorName": "Red" } ] }
```

- `status`: `picked` or `missing`. `bin`: the tag number, or `null`. `name` and `colorName`: left out when the phone doesn't know them. When only some were found, the part is sent twice: once `picked`, once `missing`, each with its own `qty`.
- Any 2xx means received. Otherwise the phone keeps it and sends it again later, so treat a repeat `ref` as an update. A 4xx other than 401, 403, 408, 425 and 429 is dropped. A JSON `{"error": "..."}` body is shown on the phone.

[`examples/server.js`](examples/server.js) is a complete server in about 60 lines of Node: `TOKEN=secret node examples/server.js`, then connect to `http://localhost:8787` with token `secret`.

## Development

Edit files in `src/`, then run `python3 build.py`. Tests: `node test/core.test.js`, and `python3 test/smoke.py` for the whole app in Chrome (`pip install playwright pillow`). Both run on every push to `main`. `python3 make_parts.py` rebuilds `parts.json.gz` (names and other part numbers), `elements.json.gz` (LEGO numbers for Pick a Brick) and `common.json`.

## Credits

Part names and numbers: [Rebrickable](https://rebrickable.com/downloads/), through [rb.db](https://github.com/ojuuji/rb.db). Tag detector: [AprilTag](https://github.com/AprilRobotics/apriltag) (BSD 2-Clause), through [apriltag-js-standalone](https://github.com/conix-center/apriltag-js-standalone) (BSD 3-Clause).
