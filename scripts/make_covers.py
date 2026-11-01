"""Draws Zynalive's own cover pictures (no third-party images): aurora skies, neon bokeh, sunset
mountains, starfields, waves. Output: 960x540 JPEGs in the folder given as argv[1]."""
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 960, 540
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32)


def vgrad(top, bottom, curve=1.0):
    t = (yy / (H - 1)) ** curve
    return hexrgb(top)[None, None] * (1 - t[..., None]) + hexrgb(bottom)[None, None] * t[..., None]


def glow(img, cx, cy, r, color, strength=1.0):
    d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    a = np.exp(-(d / r) ** 2)[..., None] * strength
    return img + hexrgb(color)[None, None] * a


def stars(img, n, max_b=255, seed=1):
    r = np.random.default_rng(seed)
    ys, xs = r.integers(0, int(H * 0.7), n), r.integers(0, W, n)
    b = r.uniform(80, max_b, n)
    for y, x, v in zip(ys, xs, b):
        img[y, x] = np.maximum(img[y, x], v)
    return img


def aurora_band(img, base_y, amp, freq, phase, color, width, strength):
    wave = base_y + amp * np.sin(xx / W * freq * math.pi + phase) + amp * 0.4 * np.sin(xx / W * freq * 2.7 * math.pi + phase * 1.7)
    d = (yy - wave) / width
    curtain = np.where(d < 0, np.exp(-(d * 0.35) ** 2), np.exp(-(d * 2.2) ** 2))
    shimmer = 0.75 + 0.25 * np.sin(xx / 6.0 + phase * 3)
    return img + hexrgb(color)[None, None] * (curtain * shimmer * strength)[..., None]


def mountains(img, base, rough, color, seed):
    r = np.random.default_rng(seed)
    pts = np.cumsum(r.normal(0, rough, W // 8 + 2))
    pts = pts - pts.mean()
    ridge = np.interp(np.arange(W), np.linspace(0, W, len(pts)), pts) + base
    mask = yy >= ridge[None, :]
    img[mask] = hexrgb(color)
    return img


def save(img, name, blur=0):
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    if blur:
        im = im.filter(ImageFilter.GaussianBlur(blur))
    # Fine grain so gradients don't band.
    noise = rng.normal(0, 2.2, (H, W, 3))
    im = Image.fromarray(np.clip(np.asarray(im, np.float32) + noise, 0, 255).astype(np.uint8))
    im.save(OUT / f'{name}.jpg', quality=82, optimize=True, progressive=True)


# 1 Aurora night: green/cyan curtains over a dark ridge.
img = vgrad('#020617', '#0B1530', 0.8)
img = stars(img, 500, seed=2)
img = aurora_band(img, 210, 40, 2.2, 0.3, '#34D399', 70, 0.9)
img = aurora_band(img, 170, 30, 3.1, 1.2, '#22D3EE', 55, 0.6)
img = aurora_band(img, 150, 25, 1.7, 2.4, '#A78BFA', 50, 0.35)
img = mountains(img, 450, 9, '#030712', 11)
save(img, 'aurora-night')

# 2 Violet aurora (the app's own palette).
img = vgrad('#070B14', '#1E1B4B', 0.9)
img = stars(img, 350, seed=3)
img = aurora_band(img, 230, 45, 2.0, 2.0, '#818CF8', 80, 0.8)
img = aurora_band(img, 190, 35, 2.8, 0.7, '#38BDF8', 60, 0.6)
img = aurora_band(img, 260, 30, 1.5, 3.3, '#C084FC', 70, 0.5)
img = mountains(img, 470, 7, '#05060D', 23)
save(img, 'aurora-violet')

# 3 Neon bokeh city lights.
img = vgrad('#0B0820', '#1A0B2E')
r = np.random.default_rng(5)
pil = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
dr = ImageDraw.Draw(layer)
for _ in range(70):
    cx, cy, rad = r.uniform(0, W), r.uniform(0, H), r.uniform(12, 60)
    col = r.choice(['#F472B6', '#38BDF8', '#A78BFA', '#FBBF24', '#22D3EE'])
    c = tuple(int(v) for v in hexrgb(col)) + (int(r.uniform(50, 140)),)
    dr.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=c)
layer = layer.filter(ImageFilter.GaussianBlur(4))
pil = Image.alpha_composite(pil, layer).convert('RGB')
save(np.asarray(pil, np.float32), 'neon-bokeh')

# 4 Sunset over mountains.
img = vgrad('#1E1B4B', '#F97316', 1.4)
img = glow(img, W * 0.62, 330, 120, '#FDE68A', 0.9)
img = mountains(img, 360, 10, '#4C1D95', 31)
img = mountains(img, 420, 8, '#2E1065', 32)
img = mountains(img, 480, 6, '#140728', 33)
save(img, 'sunset-peaks')

# 5 Ocean at dusk with a moon.
img = vgrad('#0F172A', '#0E7490', 1.1)
img = glow(img, W * 0.3, 140, 70, '#E0F2FE', 0.8)
img = stars(img, 200, seed=8)
horizon = 320
sea = yy > horizon
img[sea] = (vgrad('#155E75', '#020617', 1.0))[sea]
for k in range(0, H - horizon, 6):
    y = horizon + k
    x0 = W * 0.3 - 60 + np.sin(k) * 20
    img[y:y + 2, int(max(0, x0)):int(min(W, x0 + 120 - k * 0.3))] += 60
save(img, 'moon-ocean', blur=0.6)

# 6 Gradient mesh: cyan → indigo → violet (brand).
img = vgrad('#0B1020', '#0B1020')
for cx, cy, rr, col in [(150, 120, 380, '#38BDF8'), (700, 150, 360, '#818CF8'), (500, 520, 420, '#A78BFA'), (900, 480, 260, '#F472B6')]:
    img = glow(img, cx, cy, rr, col, 0.75)
save(img, 'brand-mesh')

# 7 Starfield galaxy.
img = vgrad('#000000', '#0A0A23')
img = stars(img, 1400, seed=9)
off = yy - (H * 0.5 + (xx - W / 2) * 0.35)
wob = 40 * np.sin(xx / 90.0) + 25 * np.sin(xx / 37.0 + 1.3)
band = np.exp(-((off + wob * 0.4) / 150) ** 2)
core = np.exp(-((off + wob) / 45) ** 2) * (0.6 + 0.4 * np.sin(xx / 23.0) ** 2)
img += hexrgb('#4C1D95')[None, None] * (band * 0.55)[..., None]
img += hexrgb('#C084FC')[None, None] * (core * 0.45)[..., None]
img = glow(img, W * 0.55, H * 0.55, 90, '#FDE68A', 0.35)
img = stars(img, 900, seed=10)
save(img, 'galaxy', blur=0.8)

# 8 Golden hour desert dunes.
img = vgrad('#FDBA74', '#FDE68A', 1.0)
img = glow(img, W * 0.75, 120, 90, '#FFF7ED', 0.9)
for i, (base, col) in enumerate([(300, '#F59E0B'), (360, '#D97706'), (430, '#B45309'), (500, '#78350F')]):
    ridge = base + 30 * np.sin(np.arange(W) / (140 + i * 30) + i * 1.3)
    img[yy >= ridge[None, :]] = hexrgb(col)
save(img, 'desert-gold', blur=0.8)

# 9 Cherry blossom pink sky.
img = vgrad('#FBCFE8', '#C4B5FD', 1.0)
r = np.random.default_rng(12)
pil = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
dr = ImageDraw.Draw(layer)
for _ in range(160):
    cx, cy, rad = r.uniform(0, W), r.uniform(0, H), r.uniform(4, 14)
    dr.ellipse([cx - rad, cy - rad * 0.7, cx + rad, cy + rad * 0.7], fill=(255, 255, 255, int(r.uniform(60, 160))))
layer = layer.filter(ImageFilter.GaussianBlur(1.5))
save(np.asarray(Image.alpha_composite(pil, layer).convert('RGB'), np.float32), 'blossom-sky')

# 10 Emerald forest mist.
img = vgrad('#064E3B', '#022C22', 1.0)
img = glow(img, W * 0.5, 160, 260, '#A7F3D0', 0.5)
for i in range(5):
    img = mountains(img, 250 + i * 55, 6 + i, ['#065F46', '#064E3B', '#053B2F', '#042F26', '#021B16'][i], 40 + i)
save(img, 'forest-mist', blur=0.7)

# 11 Neon grid (synthwave).
img = vgrad('#0B0320', '#3B0764', 1.2)
img = glow(img, W / 2, 250, 110, '#F472B6', 0.9)
horizon = 300
g = np.zeros((H, W), np.float32)
for k in range(1, 18):
    y = int(horizon + (k ** 1.8) * 1.6)
    if y < H:
        g[y:y + 2] = 1
for k in range(-20, 21):
    x_far = W / 2 + k * 18
    x_near = W / 2 + k * 160
    for y in range(horizon, H):
        t = (y - horizon) / (H - horizon)
        x = int(x_far + (x_near - x_far) * t)
        if 0 <= x < W:
            g[y, x:x + 2] = 1
img[horizon:] = vgrad('#120024', '#000000')[horizon:]
img += hexrgb('#22D3EE')[None, None] * g[..., None] * 0.9
save(img, 'synthwave', blur=0.5)

# 12 Rainy night street glow.
img = vgrad('#0F172A', '#111827')
for cx, col in [(160, '#F59E0B'), (420, '#38BDF8'), (700, '#F472B6'), (880, '#A78BFA')]:
    img = glow(img, cx, 200, 70, col, 0.8)
    img = glow(img, cx, 470, 50, col, 0.35)
r = np.random.default_rng(14)
for _ in range(900):
    x, y, ln = int(r.uniform(0, W)), int(r.uniform(0, H)), int(r.uniform(8, 22))
    img[y:min(H, y + ln), x:x + 1] += 35
save(img, 'rainy-night', blur=0.4)

print(sorted(p.name for p in OUT.glob('*.jpg')))
