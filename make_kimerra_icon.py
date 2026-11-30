import base64
import io
import math
import os
import struct
from PIL import Image

REF_PATH = r"C:/Users/trix/.gemini/antigravity/brain/f440e5be-68f8-4882-ac49-255fe0e896e4/.user_uploaded/media_1796057480805_6de58859.jpg"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RES_DIR = os.path.join(BASE_DIR, "res")
SRC_DIR = os.path.join(BASE_DIR, "src")


def find_circle_bounds(im):
    w, h = im.size
    px = im.load()
    # Sample corner background color
    bg = px[4, 4]
    min_x, min_y = w, h
    max_x, max_y = -1, -1
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y][:3]
            if abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) > 28:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    cx = (min_x + max_x) / 2.0
    cy = (min_y + max_y) / 2.0
    rx = (max_x - min_x) / 2.0
    ry = (max_y - min_y) / 2.0
    r = min(rx, ry)
    return cx, cy, r


def build_circular_rgba(im, cx, cy, r_src, out_size):
    # Crop tight square around the detected circle (trimming 1.5px rim to avoid dark edge halo)
    trim = 1.6
    r_eff = max(10.0, r_src - trim)
    left = cx - r_eff
    top = cy - r_eff
    right = cx + r_eff
    bottom = cy + r_eff

    # Oversample at 4x out_size or at least out_size*2 for crisp anti-aliased alpha mask
    hi_size = max(out_size * 4, 512)
    cropped = im.convert("RGBA").crop((left, top, right, bottom)).resize((hi_size, hi_size), Image.Resampling.LANCZOS)

    mask = Image.new("L", (hi_size, hi_size), 0)
    mpx = mask.load()
    hc = (hi_size - 1) / 2.0
    hr = hi_size / 2.0 - 1.5
    for y in range(hi_size):
        dy = y - hc
        for x in range(hi_size):
            dx = x - hc
            dist = math.hypot(dx, dy)
            d = dist - hr
            if d <= -1.0:
                mpx[x, y] = 255
            elif d >= 1.0:
                mpx[x, y] = 0
            else:
                mpx[x, y] = int(max(0, min(255, round((1.0 - (d + 1.0) * 0.5) * 255))))

    r_ch, g_ch, b_ch, _ = cropped.split()
    hi_rgba = Image.merge("RGBA", (r_ch, g_ch, b_ch, mask))
    return hi_rgba.resize((out_size, out_size), Image.Resampling.LANCZOS)


def save_multi_ico(images_by_size, ico_path):
    entries = []
    for sz, img in sorted(images_by_size.items()):
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        entries.append((sz, buf.getvalue()))

    count = len(entries)
    header = struct.pack("<HHH", 0, 1, count)
    dir_entries = bytearray()
    payload = bytearray()
    offset = 6 + count * 16
    for sz, png_bytes in entries:
        wb = 0 if sz >= 256 else sz
        hb = 0 if sz >= 256 else sz
        dir_entries.extend(struct.pack("<BBBBHHII", wb, hb, 0, 0, 1, 32, len(png_bytes), offset))
        payload.extend(png_bytes)
        offset += len(png_bytes)

    with open(ico_path, "wb") as f:
        f.write(header)
        f.write(dir_entries)
        f.write(payload)


def main():
    os.makedirs(RES_DIR, exist_ok=True)
    os.makedirs(SRC_DIR, exist_ok=True)

    im = Image.open(REF_PATH).convert("RGB")
    cx, cy, r_src = find_circle_bounds(im)
    print(f"Detected circle: cx={cx:.2f}, cy={cy:.2f}, r={r_src:.2f} (from {im.size})")

    sizes = [16, 24, 32, 48, 64, 128, 256]
    by_size = {sz: build_circular_rgba(im, cx, cy, r_src, sz) for sz in sizes}

    kimerra_ico = os.path.join(RES_DIR, "kimerra.ico")
    telecord_ico = os.path.join(RES_DIR, "telecord.ico")
    save_multi_ico(by_size, kimerra_ico)
    save_multi_ico(by_size, telecord_ico)

    logo_256 = os.path.join(RES_DIR, "kimerra_logo.png")
    by_size[256].save(logo_256, format="PNG", optimize=True)

    splash_72 = build_circular_rgba(im, cx, cy, r_src, 72)
    splash_png = os.path.join(RES_DIR, "kimerra_splash.png")
    splash_72.save(splash_png, format="PNG", optimize=True)

    # Generate 128x128 optimized data URL for UI JS
    ui_buf = io.BytesIO()
    by_size[128].save(ui_buf, format="PNG", optimize=True)
    b64 = base64.b64encode(ui_buf.getvalue()).decode("ascii")
    js_path = os.path.join(SRC_DIR, "00_kimerra_logo.js")
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("(function () {\n")
        f.write('  "use strict";\n')
        f.write("  const NS = (window.Kimerra = window.TeleCord = window.YanTrixcord = window.Kimerra || window.TeleCord || {});\n")
        f.write(f'  NS.KIMERRA_LOGO_DATA_URL = "data:image/png;base64,{b64}";\n')
        f.write("})();\n")

    print(
        f"LOGO_ASSETS_OK ico={os.path.getsize(kimerra_ico)} "
        f"logo256={os.path.getsize(logo_256)} splash72={os.path.getsize(splash_png)} "
        f"js={os.path.getsize(js_path)}"
    )


if __name__ == "__main__":
    main()
