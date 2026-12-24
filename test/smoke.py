"""Runs the built page in Chrome with a fake camera and does what a person would.

pip install playwright pillow; needs Google Chrome. python3 test/smoke.py [folder for screenshots]
"""
import asyncio
import functools
import http.server
import io
import json
import os
import pathlib
import sys
import tempfile
import threading

from PIL import Image
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
TMP = pathlib.Path(tempfile.mkdtemp())
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
os.environ["NO_PROXY"] = "localhost,127.0.0.1"
TAGS = json.loads((ROOT / "src/tags36h11.json").read_text())
fails, errors = [], []


def ok(value, text):
    print("ok  " if value else "FAIL", text)
    if not value:
        fails.append(text)


def video(name, tags):
    """A one-picture camera: tags are (id, center x, center y, side) in a 1280 x 720 frame."""
    im = Image.new("L", (1280, 720), 200)
    for tag, cx, cy, side in tags:
        bits = bin(int(TAGS[tag], 16))[2:].zfill(64)
        t = Image.new("L", (10, 10), 255)
        t.putdata([255 if x in (0, 9) or y in (0, 9) or bits[(y - 1) * 8 + x - 1] == "1" else 0 for y in range(10) for x in range(10)])
        full = side * 10 // 8
        im.paste(t.resize((full, full), 0), (cx - full // 2, cy - full // 2))
    frame = b"FRAME\n" + im.tobytes() + b"\x80" * (640 * 360 * 2)
    (TMP / f"{name}.y4m").write_bytes(b"YUV4MPEG2 W1280 H720 F20:1 Ip A1:1 C420\n" + frame * 10)


video("mid", [(31, 560, 250, 110), (32, 720, 250, 110), (33, 560, 450, 110), (34, 720, 450, 110)])
video("far", [(31, 560, 260, 52), (32, 720, 260, 52), (33, 560, 420, 52), (34, 720, 420, 52)])
video("near", [(31, 640, 420, 300)])
video("pair", [(33, 560, 420, 100), (34, 720, 420, 100)])
video("empty", [])


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{server.server_port}/"
buf = io.BytesIO()
Image.new("RGB", (120, 60), (200, 30, 20)).save(buf, "PNG")


async def launch(p, scene, profile="main"):
    c = await p.chromium.launch_persistent_context(
        str(TMP / profile), channel="chrome", headless=True, viewport={"width": 390, "height": 844}, accept_downloads=True,
        permissions=["camera", "clipboard-write", "clipboard-read"],
        args=["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
              f"--use-file-for-fake-video-capture={TMP / (scene + '.y4m')}", "--proxy-bypass-list=<-loopback>;127.0.0.1"])

    async def route(r):
        u = r.request.url
        if u.startswith(URL) or u.startswith("blob:"):
            await r.continue_()
        elif "ItemImage" in u or "cdn.rebrickable" in u:
            await r.fulfill(body=buf.getvalue(), content_type="image/png")
        else:
            await r.abort()

    await c.route("**/*", route)
    g = c.pages[0] if c.pages else await c.new_page()
    g.on("pageerror", lambda e: errors.append(str(e)))
    g.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_FAILED" not in m.text else None)
    await g.goto(URL)
    await g.wait_for_function("window.__app && __app.find('3001').length && !__app.S.cfg.x")
    await g.wait_for_timeout(1800)
    return c, g


async def shot(g, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        await g.screenshot(path=str(SHOTS / f"{name}.png"))


def wanted(rows):
    return "<INVENTORY>" + "".join(
        f"<ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>{i}</ITEMID><COLOR>{c}</COLOR><MINQTY>{q}</MINQTY><QTYFILLED>{f}</QTYFILLED></ITEM>" for i, c, q, f in rows) + "</INVENTORY>"


LIST = wanted([("3069b", 1, 9, 2), ("3070b", 1, 4, 0), ("4519", 86, 12, 0), ("3794b", 5, 2, 0), ("3001", 5, 2, 0), ("3002", 5, 3, 0),
               ("3003", 5, 3, 0), ("3004", 5, 3, 0), ("3005", 5, 3, 0), ("3010", 5, 3, 0), ("3023", 11, 5, 5), ("32316", 11, 2, 0), ("43093", 7, 6, 0)])


async def main():
    async with async_playwright() as p:
        c, g = await launch(p, "mid")
        js = lambda code: g.evaluate(code)
        toast = lambda: g.locator("#toast span").inner_text()

        async def tap(tag, fx=0.5, fy=0.5):
            b = await g.locator(f'.oc[data-tag="{tag}"]').bounding_box()
            await g.mouse.click(b["x"] + b["width"] * fx, b["y"] + b["height"] * fy)
            await g.wait_for_timeout(300)

        # new user, mapping
        await shot(g, "new")
        ok("0/300" in await g.locator("#intro").inner_text(), "a new user is offered the common lists")
        await g.locator("#intro [data-common=technic]").click()
        await g.wait_for_timeout(600)
        await tap(31)
        ok("→ #31" in await toast(), "tapping a tag maps the part: " + await toast())
        await g.locator("#aSkip").click()
        ok(await js("__app.S.exc.length") == 0, "skipping a common part makes no exception")
        await g.go_back()
        await g.wait_for_timeout(300)
        ok(await js("__app.S.ui.assign") is None and g.url.startswith(URL), "Back ends mapping and stays in the app")
        await js("""() => { const a = __app; a.S.bins = {}; for (const [b, i] of [[31,'3069b'],[31,'3070'],[32,'4519'],[32,'15573'],[33,'3001'],[33,'3002'],[33,'3003'],
          [33,'3004'],[33,'3005'],[34,'3010'],[34,'3023'],[40,'32316']]) a.assign(b, 'P', i, 'all'); a.draw() }""")

        # mold variants share a bin until one gets its own
        ok(await js("__app.binFor('P','3794b',5)") == 32, "an old mold is found in the new mold's bin")
        await js("__app.assign(34,'P','3794b','all')")
        ok(await js("[__app.binFor('P','3794b',5), __app.binFor('P','15573',5), __app.binFor('P','3794a',5)].join()") in ("34,32,32", "34,32,34"), "a mold given its own bin stays there")
        await js("() => { const b = __app.S.bins[34]; b.parts = b.parts.filter(p => p.id !== '3794b'); __app.assign(34,'P','3010','all') }")

        # the shelf is learned from tags seen together
        a, b_ = await js("__app.S.places[31]"), await js("__app.S.places[34]")
        ok(a and b_ and a["g"] == b_["g"] and abs(b_["x"] - a["x"] - 1.45) < .15 and abs(b_["y"] - a["y"] - 1.82) < .15, "places of tags are learned")

        # put away: search lights the bins of everything in hand
        for q in ("3069", "4519", "32316"):
            await g.fill("#q", q)
            await g.wait_for_timeout(300)
            await g.locator(f'#results [data-id="{q}"]').click()
            await g.wait_for_timeout(200)
        await g.wait_for_timeout(400)
        await shot(g, "putaway")
        ok(await js("[...document.querySelectorAll('.oc.lit')].map(e => e.dataset.tag).sort().join()") == "31,32", "bins of the parts in hand light up")
        ok(await g.locator("#way").is_hidden(), "no arrow while a wanted bin is in view")
        await tap(31)
        ok("put away" in await toast() and await js("__app.S.ui.hand.length") == 2, "tapping a lit bin puts the part away")
        await tap(32)
        ok(await g.locator("#way").is_visible() and "#40" in await g.locator("#way").inner_text() and await g.locator("#wayA").is_hidden(), "a bin never seen has no arrow")
        await js("() => { const p = __app.S.places; p[40] = { ...p[31], x: p[31].x + 9 } }")
        await g.wait_for_timeout(300)
        await shot(g, "arrow")
        turn = await js("new DOMMatrix(getComputedStyle(document.querySelector('#wayA')).transform)")
        ok(await g.locator("#wayA").is_visible() and turn["a"] > .9, "the arrow points right to a bin on the right")
        await js("() => { const p = __app.S.places; p[40] = { ...p[31], x: p[31].x + .7, y: p[31].y + .9 } }")
        await g.wait_for_timeout(5500)
        await shot(g, "spot")
        ok(await js("!!__app.S.places[40]") and await js("__app.way.spots.length") == 1, "a bin that doesn't scan keeps its place and gets a circle")
        s = await js("__app.way.spots[0]")
        await g.mouse.click(s["x"], s["y"])
        await g.wait_for_timeout(200)
        ok(await js("__app.S.ui.page && __app.S.ui.page.tag") == 40, "tapping the circle opens the bin")
        await js("__app.go('scan')")
        await g.locator("#hand [data-hx]").click()

        # lists and picking
        await js("__app.go('data')")
        for k in range(2):
            await g.set_input_files("#dFile", {"name": "Castle.xml", "mimeType": "text/xml", "buffer": LIST.encode()})
            await g.wait_for_timeout(900)
            if k == 0:
                ok("1 part " in await g.locator("#modal").inner_text(), "one part has no bin")
                await g.locator('#modal [data-v="0"]').click()
        ok(await js("__app.S.lists.length") == 1, "the same file twice is one list")
        await js("() => { const p = __app.S.places; p[40] = { ...p[31], x: p[31].x + 9 } }")
        await g.locator("#dStart").click()
        await g.wait_for_timeout(500)
        t = await js("__app.S.session.items.find(i => i.id === '3069b')")
        ok(t["qty"] == 7 and t["bin"] == 31, "only what is still wanted is picked")
        await js("__app.flush()")
        await c.close()

        c, g = await launch(p, "far")
        x = await g.locator('.oc[data-tag="33"]').inner_text()
        ok("5" in x and "parts" in x and "×" not in x, "far away only the number of parts shows")
        ok(await g.locator("#openList").is_hidden(), "no list button with several bins in view")
        await shot(g, "far")
        await c.close()

        c, g = await launch(p, "pair")
        await js("() => { for (const [i, it] of __app.S.session.items.entries()) if ([33, 34].includes(it.bin)) __app.pickItem(i) }")
        await g.wait_for_timeout(300)
        await shot(g, "next")
        ok("#31" in await g.locator("#way").inner_text() or "#32" in await g.locator("#way").inner_text(), "after a pick the arrow goes to the nearest bin")
        turn = await js("new DOMMatrix(getComputedStyle(document.querySelector('#wayA')).transform)")
        ok(turn["b"] < -.8, "which is up")
        await g.wait_for_timeout(5200)
        s = await js("__app.way.spots.find(p => p.id === 31)")
        ok(s and "#31" not in await g.locator("#way").inner_text(), "the arrow moves on from a bin that doesn't scan, and its circle stays")
        await g.mouse.click(s["x"], s["y"])
        await g.wait_for_timeout(200)
        ok(await g.locator("#sheet [data-act=pick]").count() == 2, "its parts can be picked from the circle")
        await g.locator("#scrim").click(position={"x": 5, "y": 5})
        await g.locator("#way").click()
        ok(await js("[...document.querySelectorAll('[data-way]')].map(e => e.dataset.way).pop()") == "40", "bins left are in walking order")
        await shot(g, "left")
        await g.locator('[data-way="40"]').click()
        await g.wait_for_timeout(200)
        ok("#40" in await g.locator("#way").inner_text(), "a chosen bin is led to")
        await js("__app.flush()")
        await c.close()

        c, g = await launch(p, "near")
        ok("Tile 1x2" in await g.locator(".oc").inner_text(), "tiles have their name on the tag")
        await shot(g, "near")
        z = await g.locator(".oc .z").first.bounding_box()
        await g.mouse.click(z["x"] + z["width"] / 2, z["y"] + z["height"] / 2)
        await g.wait_for_timeout(200)
        await shot(g, "fit")
        await g.locator("#szOk").click()
        await shot(g, "size")
        w = await g.locator(".size").bounding_box()
        ok(abs(w["width"] - 2 * 8 * 6.3) < 1 and await js("__app.S.session.items.find(i => i.id === '3069b').st") == "open", "real size shows and picks nothing")
        cdp = await c.new_cdp_session(g)

        async def drawn(sel):  # in device pixels, as the eye sees it
            return await js(f"document.querySelector('{sel}').getBoundingClientRect().width * visualViewport.scale * devicePixelRatio")

        async def pinch(k):
            await cdp.send("Emulation.setPageScaleFactor", {"pageScaleFactor": k})
            await g.wait_for_timeout(300)

        async def zoom(k):  # the browser's own zoom: fewer, bigger CSS pixels
            await cdp.send("Emulation.setDeviceMetricsOverride", {"width": round(390 / k), "height": round(844 / k), "deviceScaleFactor": k, "mobile": False})
            await g.wait_for_timeout(300)

        was = await drawn(".size")
        await pinch(2)
        ok(await js("visualViewport.scale") > 1.5 and abs(await drawn(".size") - was) < 1, "real size holds when pinched")
        await js("document.querySelector('#szFit').click()")
        box = await drawn("#szB")
        ok(await js("visualViewport.scale") > 1.5 and abs(box - 31.8 * 6.3) < 1, "the brick box holds when pinched")
        await js("document.querySelector('#szOk').click()")
        await pinch(1)
        ok(await js("visualViewport.scale") == 1 and abs(await drawn(".size") - was) < 1, "a size set while pinched is right after")
        await zoom(1.5)
        ok(await js("devicePixelRatio") == 1.5 and abs(await drawn(".size") - was) < 1, "real size holds when the browser is zoomed")
        await zoom(1)
        await g.locator("#scrim").click(position={"x": 5, "y": 5})

        # the bin's list stays open while picking
        ink = await js("(() => { const c = document.querySelector('.oc .tx'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 128; return n / (d.length / 4) })()")
        ok(ink > .01, "a card's words are painted on its canvas")
        await shot(g, "openlist")
        await g.locator("#openList").click()
        rows = await g.locator("#sheet .mrow").count()
        k = await g.locator("#sheet [data-act=pick]").first.get_attribute("data-i")
        row = g.locator(f'#sheet [data-row="{k}"]')
        await row.locator("[data-act=pick]").click()
        await g.wait_for_timeout(500)
        await shot(g, "listundo")
        ok(await js(f"__app.S.session.items[{k}].st") == "picked" and await row.locator(".cd").count() == 1 and await g.locator("#toast").is_hidden(), "a part picked in the list counts down in its row")
        ok(await g.locator("#sheet").is_visible() and await g.locator("#sheet .mrow").count() == rows, "and the list stays open")
        await g.wait_for_timeout(6000)
        await shot(g, "listgray")
        ok(await row.locator(".cd").count() == 0 and "undo" in await row.inner_text(), "then it goes gray")
        await row.locator("[data-act=reopen]").click()
        ok(await js(f"__app.S.session.items[{k}].st") == "open" and await row.locator("[data-act=pick]").count() == 1, "and can still be put back")
        k = await js("__app.S.session.items.findIndex(i => i.id === '3069b')")
        row = g.locator(f'#sheet [data-row="{k}"]')
        await row.locator("[data-act=miss]").click()
        await row.locator("[data-act=found]").click()
        await g.fill("#mNum", "3")
        await g.locator('#modal [data-v="1"]').click()
        await g.wait_for_timeout(200)
        ok(await js(f"__app.S.session.items[{k}].got") == 3 and await g.locator("#sheet").is_visible(), "some found works from the list")
        await row.locator("[data-act=reopen]").click()
        await g.locator("#blDone").click()
        ok(await g.locator("#sheet").is_hidden() and await js(f"__app.S.session.items[{k}].st") == "open", "Done closes the list")

        # some found
        i = await js("__app.S.session.items.findIndex(i => i.id === '3069b')")
        await js(f"__app.missItem({i})")
        await shot(g, "miss")
        await g.locator("#textra").click()
        await g.fill("#mNum", "5")
        await shot(g, "some")
        await g.locator('#modal [data-v="1"]').click()
        await g.wait_for_timeout(200)
        ok(await js(f"__app.S.session.items[{i}].got") == 5 and "5 of 7" in await toast(), "some found is kept")
        await g.locator("#undo").click()
        ok(await js(f"__app.S.session.items[{i}].st") == "open", "and can be undone")
        await js(f"__app.missItem({i})")
        await g.locator("#textra").click()
        await g.fill("#mNum", "5")
        await g.locator('#modal [data-v="1"]').click()

        # report
        await g.locator("#pFin").click()
        await g.locator('#modal [data-v="1"]').click()
        await g.wait_for_timeout(800)
        await shot(g, "report")
        ok((await g.locator("#rXml").bounding_box())["y"] < (await g.locator("#full .mrow").first.bounding_box())["y"], "report buttons are above the missing parts")

        async def saved(sel):
            async with g.expect_download() as d:
                await g.locator(sel).click()
            return pathlib.Path(await (await d.value).path()).read_text()

        ok("<ITEMID>3069</ITEMID><COLOR>1</COLOR><MINQTY>2</MINQTY>" in await saved("#rXml"), "the missing list asks only for the rest, by BrickLink number")
        csv = await saved("#rCsv")
        ok(csv.startswith("elementId,quantity\n") and ",2\n" in csv, "Pick a Brick file")
        ok("<ITEMID>3069</ITEMID><COLOR>1</COLOR><MINQTY>9</MINQTY><QTYFILLED>7</QTYFILLED>" in await saved("#rFill"), "the filled list adds what was found")

        # backup reminder, backup and restore
        await g.locator("#rClose").click()
        await js("() => { __app.S.cfg.mapAt = Date.now() - 3 * 864e5; __app.go('scan') }")
        await shot(g, "nag")
        backup = await saved("#nagGo")
        await g.wait_for_timeout(200)
        ok(await g.locator("#nagGo").count() == 0, "backing up ends the reminder")
        n = await js("Object.keys(__app.S.bins).length")
        await js("() => { __app.S.bins = {}; __app.S.places = {}; __app.go('data') }")
        await g.set_input_files("#dImp", {"name": "b.json", "mimeType": "application/json", "buffer": backup.encode()})
        await g.locator('#modal [data-v="1"]').click()
        await g.wait_for_timeout(600)
        ok(await js("Object.keys(__app.S.bins).length") == n and await js("!!__app.S.places[31]"), "restore brings back bins and places")
        await c.close()
    ok(not errors, f"no page errors {errors[:3]}")
    print(f"{len(fails)} failed")
    os._exit(1 if fails else 0)


asyncio.run(main())
