# LEGO bin scanner

Camera test for scanning AprilTag labels on storage bins while walking past them. The goal is to highlight bins holding parts from a BrickLink wanted list. So far it is only the camera test: "pick" bins are marked by hand and nothing talks to BrickLink.

## Run it

Browsers only open the camera on HTTPS or localhost.

```
python3 -m http.server 8000
adb reverse tcp:8000 tcp:8000   # phone on USB with debugging on
```

Open http://localhost:8000/ in Chrome on the phone. Any HTTPS static host also works.

Modes: live camera, analysis of a recorded walk video, and a simulated shelf with speed, shutter and distance sliders. Video is processed in the browser and never uploaded.

## Tags

`lego-bin-test-tags.pdf` has AprilTag 36h11 IDs 0 to 26 with 50 mm black squares. Print at 100% and check the 100 mm line. The 36h11 family has 587 IDs.

## Files

| File | Purpose |
|---|---|
| `index.html` | Built page, self-contained apart from web fonts |
| `src/template.html` | Page source; edit this, then run `python3 build.py` |
| `make_tags.py` | Makes the PDF and `src/bits.json` (needs `opencv-contrib-python` and `reportlab`) |
| `vendor/` | Prebuilt AprilTag WebAssembly detector and its licenses |

## Known so far

- Motion blur is the main limit, so shutter speed matters more than resolution. On the simulated shelf at 0.8 m/s and 1.3 m, 1/30 s read 0 of 27 bins and 1/60 s read all 27.
- Not yet tested on a real phone.
- The official BrickLink API has no wanted list endpoint. The likely route is wanted list XML, downloaded and re-uploaded by hand, with `QTYFILLED` setting the "Have" count.

## Credits

Detector: [AprilTag](https://github.com/AprilRobotics/apriltag) (BSD 2-Clause), through [apriltag-js-standalone](https://github.com/conix-center/apriltag-js-standalone) (BSD 3-Clause).
