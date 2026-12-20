"""Build parts.json.gz: [[BrickLink part number, name], ...] for search by name.

Source: Rebrickable's downloads (https://rebrickable.com/downloads/, free to
use), through the SQLite build at https://github.com/ojuuji/rb.db, which also
has Rebrickable's BrickLink part number mapping.

    python3 make_parts.py            # downloads the latest rb.db.xz
    python3 make_parts.py rb.db      # or use a local copy
"""
import gzip, json, lzma, re, pathlib, sqlite3, sys, tempfile, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent
URL = "https://github.com/ojuuji/rb.db/releases/download/latest/rb.db.xz"

if len(sys.argv) > 1:
    db = sys.argv[1]
else:
    tmp = pathlib.Path(tempfile.gettempdir()) / "rb.db"
    with urllib.request.urlopen(URL) as r:
        tmp.write_bytes(lzma.decompress(r.read()))
    db = str(tmp)

c = sqlite3.connect(db)
rows = c.execute("""
  select coalesce((select ext_id from part_mappings m where m.part_num = p.part_num
                   and m.ext_system = 'BL' and m.is_export_id = 1 limit 1), p.part_num), p.name
  from parts p order by p.part_num""").fetchall()
seen = {}
for bl, name in rows:
    seen.setdefault(bl, name)
# Older or Rebrickable numbers for plain molds (3069b, 3062b...) as aliases, so
# lists that use them still get names. Prints and stickers are left out.
for rb, name in c.execute("select part_num, name from parts"):
    if re.fullmatch(r"\d+[a-z]?", rb):
        seen.setdefault(rb, name)
data = json.dumps([[k, v] for k, v in seen.items()], separators=(",", ":"), ensure_ascii=False)
(ROOT / "parts.json.gz").write_bytes(gzip.compress(data.encode(), 9, mtime=0))
print(len(seen), "parts")
