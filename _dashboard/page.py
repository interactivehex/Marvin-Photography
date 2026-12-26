"""Reads and rewrites the photo parts of index.html."""
import html
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "index.html"
WEB = ROOT / "images" / "web"
REMOVED = Path(__file__).resolve().parent / "removed"
GRID_SIZES = "(max-width: 600px) 60vw, (max-width: 900px) 31vw, (max-width: 1400px) 23vw, 315px"
PREFIX = {"gallery": "h", "slide": "photo", "about": "pic"}

GALLERY = re.compile(r'(<div class="gallery">\n)(.*?)(            </div>)', re.S)
LANDING = re.compile(r'(<section class="landing"[^>]*>\n)(.*?)(        </section>)', re.S)
ABOUT = re.compile(r'(<div class="about-pic blur-up" style="--blur: url\()([^)]*)(\)">\s*<img src="images/web/)([\w-]+?)(-600\.webp"[^>]*? width=")(\d+)(" height=")(\d+)')
YEAR = re.compile(r'(<footer>\s*<p>© )(.*?)( - Marvin Photos</p>)')
PHOTO = re.compile(r'data-full="images/web/([\w-]+)-full\.webp"[^>]*?--blur: url\(([^)]*)\)">\s*<img [^>]*? alt="([^"]*)" width="(\d+)" height="(\d+)"')
SLIDE = re.compile(r'--blur: url\(([^)]*)\)">\s*<img (?:data-)?src="images/web/([\w-]+)-1920\.webp"[^>]*? width="(\d+)" height="(\d+)"[^>]*>\s*'
                   r'<div class="title">(.*?)</div>\s*<div class="subtitle">(.*?)</div>', re.S)


class SiteError(Exception):
    pass


def esc(text):
    return html.escape(" ".join(str(text).split()), quote=False).replace('"', "&quot;")


def load():
    page = PAGE.read_text(encoding="utf-8")
    gallery, landing, about = GALLERY.search(page), LANDING.search(page), ABOUT.search(page)
    year = YEAR.search(page)
    if not (gallery and landing and about and year):
        raise SiteError("index.html has changed in a way the dashboard doesn't understand.")
    site = {
        "gallery": [{"stem": m[1], "blur": m[2], "alt": html.unescape(m[3]), "w": int(m[4]), "h": int(m[5])}
                    for m in PHOTO.finditer(gallery[2])],
        "slides": [{"blur": m[1], "stem": m[2], "w": int(m[3]), "h": int(m[4]),
                    "title": html.unescape(m[5]), "subtitle": html.unescape(m[6])} for m in SLIDE.finditer(landing[2])],
        "year": html.unescape(year[2]),
        "about": {"blur": about[2], "stem": about[4], "w": int(about[6]), "h": int(about[8])},
    }
    # Refuse to continue if anything was missed, so nothing can get lost on saving
    if len(site["gallery"]) != gallery[2].count("<button") or len(site["slides"]) != landing[2].count('<div class="slide'):
        raise SiteError("Some photos in index.html are written in a way the dashboard doesn't understand.")
    return site


def photo_html(p):
    s = f"images/web/{p['stem']}"
    return (f'                <button type="button" class="photo blur-up" data-full="{s}-full.webp" style="--ratio: {p["w"] / p["h"]:.4f}; --blur: url({p["blur"]})">\n'
            f'                    <img src="{s}-800.webp" srcset="{s}-400.webp 400w, {s}-800.webp 800w" sizes="{GRID_SIZES}"'
            f' alt="{esc(p["alt"])}" width="{p["w"]}" height="{p["h"]}" loading="lazy" decoding="async">\n'
            f'                </button>\n')


def slide_html(s, first):
    b, d = f"images/web/{s['stem']}", "" if first else "data-"
    priority = ' fetchpriority="high"' if first else ""
    return (f'            <div class="slide{" active" if first else ""} blur-up" style="--blur: url({s["blur"]})">\n'
            f'                <img {d}src="{b}-1920.webp" {d}srcset="{b}-1280.webp 1280w, {b}-1920.webp 1920w" sizes="max(100vw, 178vh)" alt="{esc(s["title"])}" width="{s["w"]}" height="{s["h"]}"{priority}>\n'
            f'                <div class="title">{esc(s["title"])}</div>\n'
            f'                <div class="subtitle">{esc(s["subtitle"])}</div>\n'
            f'            </div>\n')


def dots_html(count):
    dots = "".join(f'                <button type="button" class="dot{"" if i else " active"}" data-slide="{i}" aria-label="Show slide {i + 1}"></button>\n'
                   for i in range(count))
    return f'            <div class="dots">\n{dots}            </div>\n'


def render(page, site):
    page = GALLERY.sub(lambda m: m[1] + "".join(map(photo_html, site["gallery"])) + m[3], page, count=1)
    slides = "".join(slide_html(s, i == 0) for i, s in enumerate(site["slides"]))
    page = LANDING.sub(lambda m: m[1] + slides + dots_html(len(site["slides"])) + m[3], page, count=1)
    page = YEAR.sub(lambda m: m[1] + esc(site["year"]) + m[3], page, count=1)
    a = site["about"]
    return ABOUT.sub(lambda m: m[1] + a["blur"] + m[3] + a["stem"] + m[5] + str(a["w"]) + m[7] + str(a["h"]), page, count=1)


def save(site):
    if not site["gallery"] or not site["slides"]:
        raise SiteError("Keep at least one photo here. To swap it, use Replace.")
    text = render(PAGE.read_text(encoding="utf-8"), site)
    temp = PAGE.with_suffix(".tmp")
    temp.write_text(text, encoding="utf-8", newline="\n")
    temp.replace(PAGE)


def new_stem(kind):
    """The next unused name. Names are never reused, so browsers can't show an old photo."""
    prefix = PREFIX[kind]
    folders = [ROOT / "images", WEB, REMOVED]
    names = [f.name for folder in folders if folder.exists() for f in folder.iterdir()]
    used = [int(m[1]) for n in names if (m := re.match(prefix + r"(\d+)[-.]", n))]
    return f"{prefix}{max(used, default=1) + 1}"


def set_aside(stem):
    """Move a photo's files out of the website into _dashboard/removed (never deleted)."""
    REMOVED.mkdir(exist_ok=True)
    originals = [f for f in (ROOT / "images").glob(stem + ".*") if f.is_file()]
    for f in [*WEB.glob(stem + "-*.webp"), *originals]:
        shutil.move(str(f), str(REMOVED / f.name))
