"""Inline the detector and tag bitmaps into one self-contained index.html."""
import base64
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent
VENDOR = ROOT / "vendor/apriltag-js-standalone"

lib = (VENDOR / "apriltag_wasm.js").read_text()
assert "</script" not in lib
html = (ROOT / "src/template.html").read_text()
for mark, value in {
    "/*LIB*/": lib,
    "/*WASM*/": base64.b64encode((VENDOR / "apriltag_wasm.wasm").read_bytes()).decode(),
    "/*BITS*/": (ROOT / "src/bits.json").read_text(),
}.items():
    assert html.count(mark) == 1, mark
    html = html.replace(mark, value)
(ROOT / "index.html").write_text(html)
