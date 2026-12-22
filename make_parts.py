"""Build the part data that ships with the app:

parts.json.gz     {"p": [[BrickLink part number, name, info?], ...],
                   "a": {LDraw or Rebrickable number: BrickLink number},
                   "m": [[numbers of one part's mold variants], ...]}
                  info: 1 Duplo, 2 printed or stickered, plus 4 x how common
                  the part is (log2 of the sets it is in).
elements.json.gz  {BrickLink part number: [BrickLink color, LEGO element, ...]}
                  for the Pick a Brick export.
common.json       {"bricks": [...], "technic": [...], "minifig": [...]}: the 300
                  plain parts of each kind found in the most sets.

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
sets = dict(c.execute("select part_num, num_sets from part_stats"))  # slow: a few seconds to a minute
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

# Other numbers for the same part (LDraw 3069b, BrickLink 3069), so Studio files
# find the right bin. Never for a number BrickLink itself uses, or one that
# could mean two parts. LDraw numbers come first: the app also uses them for
# Rebrickable's pictures.
BL_IDS = {r[0] for r in c.execute("select ext_id from part_mappings where ext_system = 'BL'")}
to_bl = dict(c.execute("select part_num, ext_id from part_mappings where ext_system = 'BL' and is_export_id = 1"))
alias = {}
for rb, ld in c.execute("select part_num, ext_id from part_mappings where ext_system = 'LD' order by is_export_id desc, part_num"):
    if rb in to_bl and ld not in BL_IDS and ld != to_bl[rb]:
        alias.setdefault(ld, set()).add(to_bl[rb])
for rb, bl in sorted(to_bl.items()):
    if rb not in BL_IDS and rb != bl and re.fullmatch(r"\d+[a-z]?", rb) and cat.get(rb) != STICKERS:
        alias.setdefault(rb, set()).add(bl)
alias = {k: v.pop() for k, v in alias.items() if len(v) == 1}


def write_gz(name, obj):
    raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode()
    (ROOT / name).write_bytes(gzip.compress(raw, 9, mtime=0))


# Mold variants: the same part from an older or newer mold. Rebrickable also
# links different masks and creatures this way; those are left out.
root = {}


def top(x):
    while root.setdefault(x, x) != x:
        x = root[x]
    return x


for a, b in c.execute("select child_part_num, parent_part_num from part_relationships where rel_type = 'M'"):
    if not any(cat.get(p) in {41, 42, 43, STICKERS} or names.get(p, "").startswith(("Large Figure", "Creature")) for p in (a, b)):
        root[top(a)] = top(b)
molds = {}
for rb in root:
    if rb in to_bl:
        molds.setdefault(top(rb), set()).add(to_bl[rb])
molds = sorted(sorted(v) for v in molds.values() if len(v) > 1)
print(len(molds), "parts with mold variants")

write_gz("parts.json.gz", {"p": [[k, n, f] if f else [k, n] for k, (n, f) in seen.items() if k not in alias], "a": alias, "m": molds})
print(len(seen), "parts,", len(alias), "other numbers")

# LEGO element number for each part and color. Several can exist; the highest is the newest.
color_bl = dict(c.execute("select id, ext_id from color_mappings where ext_system = 'BL' and is_export_id = 1"))
elements = {}
for el, rb, col in c.execute("select element_id, part_num, color_id from elements"):
    if rb in to_bl and color_bl.get(col):
        e = elements.setdefault(to_bl[rb], {})
        e[color_bl[col]] = max(el, e.get(color_bl[col], 0))
write_gz("elements.json.gz", {k: [x for kv in sorted(v.items()) for x in kv] for k, v in sorted(elements.items())})
print(sum(map(len, elements.values())), "elements")

# The plain parts in the most sets, by kind. No color: mapping them maps every color.
TECHNIC = {8, 12, 22, 25, 26, 40, 46, 51, 52, 53, 54, 55}
MINIFIG = {27, 65, 70, 71, 72, 73}  # hats, hair, tools, weapons, neck and hip wear
# Duplo, gear, stickers, figures, other systems, electronics and separators
SKIP_CATS = {*DUPLO_CATS, STICKERS, 13, 17, 41, 42, 43, 44, 45, 48, 50, 56, 57, 59, 60, 61, 62, 63, 64, 66, 77, 78}
common = {"bricks": [], "technic": [], "minifig": []}
for rb in sorted(sets, key=lambda p: (-sets[p], p)):
    k = cat.get(rb)
    if flags(rb) or k in SKIP_CATS or rb not in to_bl:
        continue
    out = common["technic" if k in TECHNIC or names[rb].startswith("Technic") else "minifig" if k in MINIFIG else "bricks"]
    if len(out) < 300 and to_bl[rb] not in out:
        out.append(to_bl[rb])
(ROOT / "common.json").write_text(json.dumps(common, separators=(",", ":")) + "\n")
print({k: len(v) for k, v in common.items()}, "common parts")
