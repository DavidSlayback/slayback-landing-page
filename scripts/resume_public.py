"""Make the public resume (site/resume.pdf) from a PDF built in the Resume repo.

The header's phone and Gmail lines become the email alias (forwarded by Cloudflare Email Routing) and the site,
right-aligned in the resume's own Calibri, with links; metadata is reduced to title and author.

usage: uv run --no-project --with pymupdf python scripts/resume_public.py \
         ~/repos/Resume/<built>.pdf site/resume.pdf ~/repos/Resume/CALIBRI.TTF
"""
import sys

import pymupdf

src, out, font_file = sys.argv[1:4]
doc = pymupdf.open(src)
page = doc[0]

RIGHT = 552.0
SIZE = 8.97
# (old text, new text, link) on the header's right column, top to bottom.
SWAPS = [
    ("(410) 920‐2810", "david@davidslayback.dev", "mailto:david@davidslayback.dev"),
    ("david.slayback2010@gmail.com", "davidslayback.dev", "https://davidslayback.dev/"),
]

spans = [s for b in page.get_text("dict")["blocks"] for line in b.get("lines", []) for s in line["spans"]]
targets = []
for old, new, uri in SWAPS:
    span = next(s for s in spans if s["text"] == old)
    targets.append((pymupdf.Rect(span["bbox"]), span["origin"], new, uri))
    page.add_redact_annot(pymupdf.Rect(span["bbox"]))
for link in page.get_links():  # drop any link that sat on the old text
    if any(link["from"].intersects(t[0]) for t in targets):
        page.delete_link(link)
page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE)

font = pymupdf.Font(fontfile=font_file)
page.insert_font(fontname="calibri", fontfile=font_file)
for _, origin, new, uri in targets:
    width = font.text_length(new, fontsize=SIZE)
    x = RIGHT - width
    page.insert_text((x, origin[1]), new, fontname="calibri", fontsize=SIZE, color=(0, 0, 0))
    page.insert_link({"kind": pymupdf.LINK_URI, "uri": uri,
                      "from": pymupdf.Rect(x, origin[1] - SIZE * 0.8, RIGHT, origin[1] + SIZE * 0.25)})

doc.subset_fonts()
doc.set_metadata({k: v for k, v in doc.metadata.items() if k in ("title", "format", "creator", "producer")}
                 | {"title": "David Slayback - Resume", "author": "David Slayback"})
doc.del_xml_metadata()
doc.save(out, garbage=4, deflate=True, clean=True)

check = pymupdf.open(out)
text = "".join(p.get_text() for p in check)
assert "gmail" not in text.lower() and "920" not in text, "old contact text survived"
print("ok:", out, len(check), "pages")
