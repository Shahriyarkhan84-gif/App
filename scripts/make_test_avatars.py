"""Draws avatars for the owner's TEST accounts: a glowing gradient orb with the username's initial,
in Zynalive's Aurora colours. Clearly not people. Output: public/avatars/test/<username>.png (256px),
served at https://zynalive.com/avatars/test/<username>.png. Usage: python3 scripts/make_test_avatars.py"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'avatars' / 'test'
FONT = ROOT / 'node_modules/@expo-google-fonts/bricolage-grotesque/800ExtraBold/BricolageGrotesque_800ExtraBold.ttf'
NAMES = ['skyline_77', 'neonwave', 'chai_lover_21', 'pixelstorm', 'moonbeam_09', 'starlight_k', 'urban_echo',
         'cloud_rider', 'velvet_vibes', 'sunny_side_5', 'night_owl_88', 'golden_hour', 'blue_comet', 'echo_hills',
         'lime_spark', 'rhythm_rush', 'paper_planes', 'mango_breeze', 'silver_fox_3', 'aurora_dream', 'cosmic_cafe',
         'rain_melody', 'happy_trails', 'zen_garden_4', 'firefly_glow']
PALETTES = [
    ('#38BDF8', '#818CF8'), ('#A78BFA', '#F472B6'), ('#22D3EE', '#34D399'), ('#F59E0B', '#F472B6'),
    ('#818CF8', '#22D3EE'), ('#FB7185', '#FBBF24'), ('#34D399', '#38BDF8'), ('#C084FC', '#38BDF8'),
    ('#F472B6', '#818CF8'), ('#FBBF24', '#F97316'), ('#6366F1', '#A78BFA'), ('#14B8A6', '#A3E635'),
]
S = 256


def rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)


def avatar(name, i):
    a, b = PALETTES[i % len(PALETTES)]
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    ang = (i * 47) % 360 * math.pi / 180
    t = ((xx - S / 2) * math.cos(ang) + (yy - S / 2) * math.sin(ang)) / S + 0.5
    t = np.clip(t, 0, 1)[..., None]
    img = rgb(a) * (1 - t) + rgb(b) * t
    # A soft highlight and a darker rim give the orb some depth.
    d = np.sqrt((xx - S * 0.35) ** 2 + (yy - S * 0.3) ** 2)
    img += 70 * np.exp(-(d / (S * 0.28)) ** 2)[..., None]
    r = np.sqrt((xx - S / 2) ** 2 + (yy - S / 2) ** 2) / (S / 2)
    img *= (1 - 0.25 * np.clip(r - 0.6, 0, 1) / 0.4)[..., None]
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA')
    # Small sparkles.
    sp = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    dr = ImageDraw.Draw(sp)
    rng = np.random.default_rng(i + 3)
    for _ in range(6):
        x, y, s = rng.uniform(30, 226), rng.uniform(30, 226), rng.uniform(2, 5)
        dr.ellipse([x - s, y - s, x + s, y + s], fill=(255, 255, 255, 150))
    im = Image.alpha_composite(im, sp.filter(ImageFilter.GaussianBlur(1)))
    # The initial, with a soft shadow.
    font = ImageFont.truetype(str(FONT), 128)
    letter = name[0].upper()
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ds = ImageDraw.Draw(shadow)
    ds.text((S / 2, S / 2 + 6), letter, font=font, fill=(6, 18, 31, 120), anchor='mm')
    im = Image.alpha_composite(im, shadow.filter(ImageFilter.GaussianBlur(6)))
    ImageDraw.Draw(im).text((S / 2, S / 2), letter, font=font, fill=(255, 255, 255, 255), anchor='mm')
    # Round it.
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, S - 1, S - 1], fill=255)
    im.putalpha(mask)
    im.save(OUT / f'{name}.png', optimize=True)


OUT.mkdir(parents=True, exist_ok=True)
for i, n in enumerate(NAMES):
    avatar(n, i)
print(len(NAMES), 'avatars in', OUT)
