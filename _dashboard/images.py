"""Makes the light, fast-loading versions of a photo in images/web/."""
import base64
import io
from pathlib import Path

from PIL import Image, ImageOps

OUT = Path(__file__).resolve().parent.parent / "images" / "web"

# kind: [(name ending, width, quality), ...]
VERSIONS = {
    "gallery": [("400", 400, 82), ("800", 800, 82), ("full", 2048, 88)],
    "slide": [("1280", 1280, 84), ("1920", 1920, 84)],
    "about": [("600", 600, 82)],
}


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


def process(data, stem, kind):
    """Save every version of a photo. Camera and location details are left out."""
    with Image.open(io.BytesIO(data)) as original:
        profile = original.info.get("icc_profile")
        img = ImageOps.exif_transpose(original).convert("RGB")
    img.info = {"icc_profile": profile}
    OUT.mkdir(parents=True, exist_ok=True)
    for ending, width, quality in VERSIONS[kind]:
        resized(img, width).save(OUT / f"{stem}-{ending}.webp", "WEBP", quality=quality, method=6, icc_profile=profile)
    return {"stem": stem, "w": img.width, "h": img.height, "blur": blur_uri(img)}
