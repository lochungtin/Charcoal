import sys, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
src, out, cols, mode = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
CW, CH = 9, 20
font = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 16)
def glyph(c):
    im = Image.new("L", (CW, CH), 0); ImageDraw.Draw(im).text((0, 2), c, 255, font=font)
    return np.asarray(im, np.float32) / 255
RAMP = " .:-=+*#%@"
EDGE = " .,:;'\"-_~=+*^/\\|()[]{}<>!iltfrjxnvczoahkbdpqwmLTYJCUXZO0Q#%&8B$@MW"
rgb = np.asarray(Image.open(src).convert("RGB"), np.float32) / 255
h, w, _ = rgb.shape; rows = round(h / w * cols * CW / CH); size = (cols * CW, rows * CH)
rgb = cv2.resize(rgb, size, interpolation=cv2.INTER_AREA)
R, Gc, B = rgb[..., 0], rgb[..., 1], rgb[..., 2]
g = .5 * R + .4 * Gc + .1 * B
g = g + 0.9 * (g - cv2.GaussianBlur(g, (0, 0), 6)) + 0.35 * (g - cv2.GaussianBlur(g, (0, 0), 30))
g = np.clip((g - .10) / (.88 - .10), 0, 1)
# blue background -> soft mask -> faint, compressed tone so the subject stands out
blue = np.clip((B - R - .06) / .10, 0, 1)
top, lft = int(size[1] * .09), int(size[0] * .4)
blue[:top, :lft] = np.maximum(blue[:top, :lft], np.clip((B - R + .06) / .06, 0, 1)[:top, :lft])
blue = cv2.GaussianBlur(blue, (0, 0), 3)
bgtone = .11 + .02 * g if mode == "dark" else .80 + .14 * g
g = g * (1 - blue) + bgtone * blue
t = g ** 1.15 if mode == "dark" else (1 - g) ** 1.0
GAIN, KEEP, MID = map(float, sys.argv[8].split(","))
K = cv2.resize(cv2.imread(sys.argv[7], 0), size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
lum = .5 * R + .4 * Gc + .1 * B
u = cols / 100
sg = 60 * u
low = cv2.GaussianBlur(lum * K, (0, 0), sg) / (cv2.GaussianBlur(K, (0, 0), sg) + 1e-4)
low = np.maximum(low, .08); ref = np.median(low[K > .9])
# even out the light (KEEP = how much of the original shading stays), then amplify features (GAIN)
det = np.log(np.maximum(lum, .02) / low)
det = det + .8 * (det - cv2.GaussianBlur(det, (0, 0), 7))
face = MID * (low / ref) ** KEEP * np.exp(np.clip(GAIN * det, -3, .45))
Ks = cv2.GaussianBlur(cv2.erode(K, np.ones((5, 5))), (0, 0), 3)
t = t * (1 - Ks) + np.clip(face, 0, 1) * Ks
EYE = float(sys.argv[9])
rd = lambda p: cv2.resize(cv2.imread(p, 0), size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
er, et = rd(sys.argv[10] + "/eyereg.png") * EYE, rd(sys.argv[10] + "/eyetone.png")
t = t * (1 - er) + et * er
HAIR = float(sys.argv[5])
M = cv2.resize(cv2.imread(sys.argv[6], 0), size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255
if HAIR > 0:
    # give the (near-black) hair a faint strand texture so it shows against an empty background
    L = np.float32(rgb.max(2)); yy = np.arange(size[1])[:, None] / size[1]
    hair = cv2.GaussianBlur(((L < .26) & (yy < .41) & (M > .5)).astype(np.float32), (0, 0), 3)
    st = cv2.GaussianBlur(L, (0, 0), 2); lo, hi = np.percentile(st[hair > .8], [5, 95])
    tex = HAIR * (.7 + .9 * np.clip((st - lo) / (hi - lo), 0, 1))
    t = np.maximum(t, tex * hair)
t = t * M
cells = t.reshape(rows, CH, cols, CW).transpose(0, 2, 1, 3).reshape(-1, CH, CW)
def feat(a):
    b = np.stack([cv2.resize(cv2.GaussianBlur(x, (0, 0), 1.5), (3, 5), interpolation=cv2.INTER_AREA) for x in a]).reshape(len(a), -1)
    return a.mean((1, 2)), b - b.mean(1, keepdims=True)
cm, cs = feat(cells)
rl = np.linspace(0, 1, len(RAMP)); flat = np.abs(cm[:, None] - rl[None]).argmin(1)
E = np.stack([glyph(c) for c in EDGE]); em, es = feat(E); k = em.max(); em, es = em / k, es / (k * 2)
d = 6 * (cm[:, None] - em[None]) ** 2 + ((cs[:, None] - es[None]) ** 2).sum(-1)
edge = d.argmin(1); struct = cs.std(1) > .11
idx = np.array([EDGE[e] if s else RAMP[f] for e, f, s in zip(edge, flat, struct)]).reshape(rows, cols)
idx[M.reshape(rows, CH, cols, CW).mean((1, 3)) < .3] = " "
lines = ["".join(r).rstrip() for r in idx]
open(out + ".txt", "w", newline="\n").write("\n".join(lines) + "\n")
bg, fg = ((13, 17, 23), (230, 237, 243)) if mode == "dark" else ((255, 255, 255), (31, 35, 40))
im = Image.new("RGB", size, bg); dr = ImageDraw.Draw(im)
for y, l in enumerate(lines): dr.text((0, y * CH + 2), l, fg, font=font)
im.save(out + ".png"); print(cols, rows, struct.mean())
