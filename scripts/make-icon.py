"""Generate the app icon assets from assets/icon-source.svg (the user's line-art fish).

Usage: python scripts/make-icon.py

The SVG is rasterized with Microsoft Edge in headless mode (transparent
background), then composed onto a warm cream rounded-square tile with Pillow:

  assets/icon-master.png  1024px master (not shipped; dev only)
  assets/icon.png         512px  (in-app brand / window)
  assets/icon.ico         256..16 (shortcut / window / uninstall entry)
  assets/tray.ico         64..16  (system tray)

If Edge is not in a standard location, set EDGE_PATH to msedge.exe.
"""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
SOURCE_SVG = ASSETS / "icon-source.svg"

TILE = (247, 242, 231, 255)   # warm cream, #F7F2E7
INK = (22, 24, 30, 255)       # soft black
INNER = 0.76                  # artwork fills 76% of the tile
RADIUS_RATIO = 0.225          # rounded-square corner radius
MASTER = 1024


def find_edge():
    candidates = [
        os.environ.get("EDGE_PATH"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    raise SystemExit(
        "找不到 Microsoft Edge，无法把 SVG 转成位图；请设置环境变量 EDGE_PATH 指向 msedge.exe。"
    )


def render_ink(size=MASTER):
    """Rasterize the SVG on a transparent canvas and return the alpha channel (ink mask)."""
    edge = find_edge()
    tmp = tempfile.mkdtemp(prefix="tq-icon-")
    try:
        svg_copy = os.path.join(tmp, "icon-source.svg")
        html = os.path.join(tmp, "render.html")
        png = os.path.join(tmp, "render.png")
        shutil.copyfile(SOURCE_SVG, svg_copy)
        with open(html, "w", encoding="utf-8") as f:
            f.write(
                "<!doctype html><html><head><meta charset=\"utf-8\"><style>"
                "html,body{margin:0;padding:0;background:transparent;overflow:hidden}"
                f"img{{width:{size}px;height:{size}px;display:block}}"
                "</style></head><body><img src=\"icon-source.svg\"></body></html>"
            )
        url = Path(html).as_uri()
        profile = os.path.join(tmp, "edge-profile")
        args = [
            edge,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            f"--user-data-dir={profile}",
            "--default-background-color=00000000",
            f"--window-size={size},{size}",
            f"--screenshot={png}",
            url,
        ]
        res = subprocess.run(
            args, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90
        )
        if not os.path.isfile(png):
            raise SystemExit(
                "Edge 没有产出渲染图。\n"
                f"exit={res.returncode}\n{(res.stderr or res.stdout)[-800:]}"
            )
        img = Image.open(png).convert("RGBA")
        if img.size != (size, size):
            img = img.resize((size, size), Image.LANCZOS)
        alpha = img.getchannel("A")
        return alpha
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def rounded_mask(size, radius):
    ss = 4
    m = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size * ss - 1, size * ss - 1], radius=radius * ss, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def compose(ink_mask, size):
    """Compose ink_mask (cropped to artwork) on a cream rounded tile at `size`."""
    cw, ch = ink_mask.size
    box = int(round(size * INNER))
    scale = box / max(cw, ch)
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    ink = ink_mask.resize((nw, nh), Image.LANCZOS)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    tile = Image.new("RGBA", (size, size), TILE)
    img.paste(tile, (0, 0), rounded_mask(size, int(round(size * RADIUS_RATIO))))
    layer = Image.new("RGBA", (nw, nh), INK)
    img.paste(layer, ((size - nw) // 2, (size - nh) // 2), ink)
    return img


def main():
    if not SOURCE_SVG.is_file():
        raise SystemExit(f"找不到图标源文件：{SOURCE_SVG}")
    alpha = render_ink(MASTER)
    bbox = alpha.point(lambda v: 255 if v > 16 else 0).getbbox()
    if not bbox:
        raise SystemExit("SVG 渲染结果是空的，无法生成图标。")
    ink_mask = alpha.crop(bbox)
    master = compose(ink_mask, MASTER)
    master.save(ASSETS / "icon-master.png", "PNG")
    icon = master.resize((512, 512), Image.LANCZOS)
    icon.save(ASSETS / "icon.png", "PNG")
    master.save(
        ASSETS / "icon.ico",
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)],
    )
    master.save(
        ASSETS / "tray.ico",
        format="ICO",
        sizes=[(64, 64), (48, 48), (32, 32), (24, 24), (16, 16)],
    )
    print(f"ink bbox: {bbox}")
    for name in ("icon-master.png", "icon.png", "icon.ico", "tray.ico"):
        path = ASSETS / name
        print(f"{name}: {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
