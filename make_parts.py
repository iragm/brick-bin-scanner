"""Build parts.json.gz: [[BrickLink part number, name, info?], ...] for search
by name (info: 1 Duplo, 2 printed or stickered, plus 4 x how common the part
is, log2 of the sets it is in), and common-parts.xml: the 200
plain parts found in the most sets, for Data › Map common parts.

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
cat = dict(c.execute("select part_num, part_cat_id from parts"))
names = dict(c.execute("select part_num, name from parts"))
printed = {r[0] for r in c.execute("select child_part_num from part_relationships where rel_type in ('P', 'T')")}
DUPLO_CATS, STICKERS = (4,), 58  # Duplo, Quatro and Primo
sets = dict(c.execute("select part_num, num_sets from part_stats"))
def info(rb):
    return flags(rb) + 4 * min(15, (sets.get(rb, 0) + 1).bit_length() - 1)
def flags(rb):
    n = names.get(rb, "")
    f = 1 if cat.get(rb) in DUPLO_CATS or re.search(r"\bduplo\b", n, re.I) else 0
    if rb in printed or cat.get(rb) == STICKERS or re.search(r"\b(print|printed|pattern|sticker|decorated)\b", n, re.I):
        f |= 2
    return f
rows = c.execute("""
  select coalesce((select ext_id from part_mappings m where m.part_num = p.part_num
                   and m.ext_system = 'BL' and m.is_export_id = 1 limit 1), p.part_num), p.name
  , p.part_num from parts p order by p.part_num""").fetchall()
seen = {}
for bl, name, rb in rows:
    seen.setdefault(bl, (name, info(rb)))
# Older or Rebrickable numbers for plain molds (3069b, 3062b...) as aliases, so
# lists that use them still get names. Prints and stickers are left out.
for rb, name in c.execute("select part_num, name from parts"):
    if re.fullmatch(r"\d+[a-z]?", rb):
        seen.setdefault(rb, (name, info(rb)))
data = json.dumps([[k, n, f] if f else [k, n] for k, (n, f) in seen.items()], separators=(",", ":"), ensure_ascii=False)
(ROOT / "parts.json.gz").write_bytes(gzip.compress(data.encode(), 9, mtime=0))
print(len(seen), "parts")

# The plain parts in the most sets. No color: mapping them maps every color.
BL = """select coalesce((select ext_id from part_mappings m where m.part_num = ? and m.ext_system = 'BL'
                     and m.is_export_id = 1 limit 1), ?)"""
SKIP_CATS = {*DUPLO_CATS, STICKERS, 13, 59, 60, 61, 62, 63, 64, 77, 78}  # figures, minidolls, non-system
top, have = [], set()
for rb, n in c.execute("select part_num, num_sets from part_stats order by num_sets desc"):
    if flags(rb) or cat.get(rb) in SKIP_CATS:
        continue
    bl = c.execute(BL, (rb, rb)).fetchone()[0]
    if bl not in have:
        have.add(bl); top.append(bl)
    if len(top) == 200:
        break
(ROOT / "common-parts.xml").write_text("<INVENTORY>\n" + "".join(
    f"<ITEM><ITEMTYPE>P</ITEMTYPE><ITEMID>{i}</ITEMID><MINQTY>1</MINQTY></ITEM>\n" for i in top) + "</INVENTORY>\n")
print(len(top), "common parts")
