"""IMG-CUT-001: cuts the product out of one photo, on this machine.

Called by scripts/product-cutouts.mjs, one photo per run, with a clean
environment (no secret): `python3 scripts/cutout.py IN OUT`. It reads IN (a
JPEG or PNG a store published), removes the background with the open
`isnet-general-use` model through rembg (no paid service, nothing leaves the
machine), trims the empty border and writes OUT as a PNG with a see-through
background, at most 1,600 px on its long side.

It prints one line of JSON and nothing else:
  {"ok": true, "width": W, "height": H, "coverage": 0.42}
  {"ok": false, "failure": "not_a_photo" | "too_large" | "no_subject"}
`no_subject`: the model kept almost nothing or almost everything, so the
result is not a cut-out (a lifestyle photo, a flat graphic) and is not kept.
"""

import json
import sys

MAX_PIXELS = 40_000_000
MAX_SIDE = 1600
# The share of the photo the product may fill and still be a cut-out.
MIN_COVERAGE = 0.02
MAX_COVERAGE = 0.97
# A pixel counts as product when it is at least this opaque (of 255).
SOLID = 128
PADDING = 0.03


def answer(value):
    print(json.dumps(value))
    return 0


def subject_box(alpha):
    """The box around the solid pixels and the share of the photo they fill."""
    solid = alpha.point(lambda a: 255 if a >= SOLID else 0)
    box = solid.getbbox()
    if box is None:
        return None, 0.0
    filled = solid.histogram()[255]
    return box, filled / float(alpha.width * alpha.height)


def padded(box, width, height):
    left, top, right, bottom = box
    pad = int(round(max(right - left, bottom - top) * PADDING))
    return (
        max(0, left - pad),
        max(0, top - pad),
        min(width, right + pad),
        min(height, bottom + pad),
    )


def main(argv):
    if len(argv) != 3:
        print("usage: cutout.py IN OUT", file=sys.stderr)
        return 2
    from PIL import Image, ImageOps

    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        with Image.open(argv[1]) as probe:
            if probe.format not in ("JPEG", "PNG"):
                return answer({"ok": False, "failure": "not_a_photo"})
            if probe.width * probe.height > MAX_PIXELS:
                return answer({"ok": False, "failure": "too_large"})
            probe.verify()
        with Image.open(argv[1]) as opened:
            turned = ImageOps.exif_transpose(opened).convert("RGBA")
            # A see-through picture is read on white, never on black.
            photo = Image.new("RGB", turned.size, (255, 255, 255))
            photo.paste(turned, mask=turned.getchannel("A"))
    except Image.DecompressionBombError:
        return answer({"ok": False, "failure": "too_large"})
    except Exception:
        return answer({"ok": False, "failure": "not_a_photo"})
    if min(photo.size) < 64:
        return answer({"ok": False, "failure": "not_a_photo"})
    # The model works at 1,024 px: a larger photo only costs time.
    photo.thumbnail((2400, 2400), Image.LANCZOS)

    from rembg import new_session, remove

    cut = remove(photo, session=new_session("isnet-general-use"))
    cut = cut.convert("RGBA")
    box, coverage = subject_box(cut.getchannel("A"))
    if box is None or coverage < MIN_COVERAGE or coverage > MAX_COVERAGE:
        return answer({"ok": False, "failure": "no_subject"})
    cut = cut.crop(padded(box, cut.width, cut.height))
    cut.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    # Too small to be a product (the app takes 16 px and more).
    if min(cut.size) < 16:
        return answer({"ok": False, "failure": "no_subject"})
    cut.save(argv[2], format="PNG", optimize=True)
    return answer(
        {
            "ok": True,
            "width": cut.width,
            "height": cut.height,
            "coverage": round(coverage, 4),
        }
    )


if __name__ == "__main__":
    sys.exit(main(sys.argv))
