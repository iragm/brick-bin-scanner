"""Build the self-contained pages.

index.html   the bin scanner app (src/app.html + src/core.js + src/app.js)
tagtest.html the original camera test (src/tagtest.html)
"""
import base64
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "src"
VENDOR = ROOT / "vendor/apriltag-js-standalone"

lib = (VENDOR / "apriltag_wasm.js").read_text()
assert "</script" not in lib
wasm = base64.b64encode((VENDOR / "apriltag_wasm.wasm").read_bytes()).decode()


def fill(template, values, out):
    html = (SRC / template).read_text()
    for mark, value in values.items():
        assert html.count(mark) == 1, (template, mark)
        assert "</script" not in value, (template, mark)
        html = html.replace(mark, value)
    (ROOT / out).write_text(html)


fill("tagtest.html", {
    "/*LIB*/": lib,
    "/*WASM*/": wasm,
    "/*BITS*/": (SRC / "bits.json").read_text(),
}, "tagtest.html")

fill("app.html", {
    "/*LIB*/": lib,
    "/*WASM*/": wasm,
    "/*TAGS*/": (SRC / "tags36h11.json").read_text(),
    "/*CORE*/": (SRC / "core.js").read_text(),
    "/*APP*/": (SRC / "app.js").read_text(),
}, "index.html")
