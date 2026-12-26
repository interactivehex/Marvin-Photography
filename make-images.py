"""Makes the light, fast-loading versions of the photos in images/.

Originals in images/ are never changed. Results go to images/web/.

To add a new gallery photo:
  1. Put it in images/ (for example images/h13.jpg)
  2. Run:  py make-images.py h13      (needs:  py -m pip install pillow)
  3. Paste the HTML it prints into the gallery in index.html and write the alt text
Run it with no names to redo every photo.
"""
import base64
import io
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

IMAGES = Path(__file__).parent / "images"
OUT = IMAGES / "web"
GRID_WIDTHS = [400, 800]
SLIDE_WIDTHS = [1280, 1920]
GRID_SIZES = "(max-width: 600px) 60vw, (max-width: 900px) 31vw, (max-width: 1400px) 23vw, 315px"


def save(img, name, quality):
    path = OUT / name
    img.save(path, "WEBP", quality=quality, method=6, icc_profile=img.info.get("icc_profile"))
    return path


def resized(img, width):
    if width >= img.width:
        return img
    small = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    small.info = img.info
    return small


def blur_uri(img):
    """A tiny copy of the photo, small enough to live inside the HTML."""
    tiny = img.resize((20, max(1, round(img.height * 20 / img.width))), Image.LANCZOS)
    buf = io.BytesIO()
    tiny.save(buf, "WEBP", quality=45, method=6)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


def process(stem):
    source = next(p for p in IMAGES.glob(stem + ".*") if p.suffix.lower() in (".jpg", ".jpeg", ".png"))
    original = Image.open(source)
    img = ImageOps.exif_transpose(original).convert("RGB")
    img.info = {"icc_profile": original.info.get("icc_profile")}

    is_slide = stem.startswith("photo")
    widths = SLIDE_WIDTHS if is_slide else [600] if stem == "pic" else GRID_WIDTHS
    files = [save(resized(img, w), f"{stem}-{w}.webp", 84 if is_slide else 82) for w in widths]
    if not is_slide and stem != "pic":
        files.append(save(resized(img, 2048), f"{stem}-full.webp", 88))
    return {"stem": stem, "source": source, "files": files, "blur": blur_uri(img), "w": img.width, "h": img.height}


def gallery_html(p, alt="DESCRIBE THE PHOTO"):
    s = f"images/web/{p['stem']}"
    return (
        f'<button type="button" class="photo blur-up" data-full="{s}-full.webp" style="--ratio: {p["w"] / p["h"]:.4f}; --blur: url({p["blur"]})">\n'
        f'    <img src="{s}-800.webp" srcset="{s}-400.webp 400w, {s}-800.webp 800w" sizes="{GRID_SIZES}"'
        f' alt="{alt}" width="{p["w"]}" height="{p["h"]}" loading="lazy" decoding="async">\n'
        f"</button>"
    )


def main():
    OUT.mkdir(exist_ok=True)
    stems = sys.argv[1:] or sorted(
        (p.stem for p in IMAGES.glob("*.jpg")), key=lambda s: (re.sub(r"\d", "", s), int(re.sub(r"\D", "", s) or 0))
    )
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(process, stems))
    for stem, p in zip(stems, results):
        sizes = ", ".join(f"{f.stem.split('-')[-1]}: {f.stat().st_size // 1024} KB" for f in p["files"])
        print(f"{p['source'].name}  {p['source'].stat().st_size // 1024} KB  ->  {sizes}")
        if sys.argv[1:] and re.fullmatch(r"h\d+", stem):
            print("\n" + gallery_html(p) + "\n")


if __name__ == "__main__":
    main()
