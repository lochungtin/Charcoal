import sys, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
src, out, cols, mode = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
FONT = "C:/Windows/Fonts/consola.ttf"
# GitHub code block: 13.6px font, 1.45 line-height -> cell aspect ~0.42; editors/terminals ~0.5
CW, CH = 9, 20
font = ImageFont.truetype(FONT, 16)
chars = [chr(c) for c in range(32, 127) if chr(c) not in "`"]
def glyph(c):
    im = Image.new("L", (CW, CH), 0); ImageDraw.Draw(im).text((0, 2), c, 255, font=font)
    return np.asarray(im, np.float32) / 255
G = np.stack([glyph(c) for c in chars])

rgb = np.asarray(Image.open(src).convert("RGB"), np.float32) / 255
# red-weighted grey: separates skin/hoodie from the blue background
g = rgb @ np.array([.80, .20, 0], np.float32)
h, w = g.shape
rows = round(h / w * cols * CW / CH)
g = cv2.resize(g, (cols * CW, rows * CH), interpolation=cv2.INTER_AREA)
g8 = np.uint8(np.clip(g, 0, 1) * 255)
g = cv2.createCLAHE(2.0, (4, 4)).apply(g8).astype(np.float32) / 255
g = np.clip(g + 1.0 * (g - cv2.GaussianBlur(g, (0, 0), 7)), 0, 1)
lo, hi = np.percentile(g, [2, 98]); g = np.clip((g - lo) / (hi - lo), 0, 1)
if mode == "light": g = 1 - g
cells = g.reshape(rows, CH, cols, CW).transpose(0, 2, 1, 3).reshape(-1, CH, CW)
# compare tone (mean) + coarse shape (3x5 blurred sub-cells)
def feat(a):
    b = np.stack([cv2.resize(cv2.GaussianBlur(x, (0, 0), 1.2), (3, 5), interpolation=cv2.INTER_AREA) for x in a]).reshape(len(a), -1)
    m = a.mean((1, 2))[:, None]
    return m, b - b.mean(1, keepdims=True)
gm, gs = feat(G); gmax = gm.max(); gm = gm / gmax; gs = gs / gmax
cm, cs = feat(cells)
d = 15 * (cm - gm.T) ** 2 * 2.0 + 0.35 * ((cs[:, None] - gs[None]) ** 2).sum(-1)
idx = d.argmin(1).reshape(rows, cols)
lines = ["".join(chars[i] for i in r).rstrip() for r in idx]
open(out + ".txt", "w", newline="\n").write("\n".join(lines) + "\n")
bg, fg = ((13, 17, 23), (230, 237, 243)) if mode == "dark" else ((255, 255, 255), (31, 35, 40))
im = Image.new("RGB", (cols * CW, rows * CH), bg); dr = ImageDraw.Draw(im)
for y, l in enumerate(lines): dr.text((0, y * CH + 2), l, fg, font=font)
im.save(out + ".png"); print(cols, rows)
