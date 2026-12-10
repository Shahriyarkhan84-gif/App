"""Makes every Zynalive logo file from the owner's Canva logo (owner, 10 Dec 2026: "update new
zynalive logo that I made with canva"; Canva design "Zynalive logo and loading screen").

Usage: python3 -I scripts/logo-from-canva.py <page1.png> <page2.png>
  page1: the neon Z logo, exported from Canva as PNG 2000x2500.
  page2: the loading screen (Z ring + ZYNALIVE), same size: the loading screen, splash and share image.
"""
import sys
from PIL import Image, ImageChops, ImageDraw

BG = (3, 2, 12)  # the Canva background (near-black navy)
src1, src2 = Image.open(sys.argv[1]).convert('RGB'), Image.open(sys.argv[2]).convert('RGB')

# The ring is centred at about (997, 1158) in the 2000x2500 export; a 1900 square holds it with its glow.
master = src1.crop((47, 208, 1947, 2108)).resize((1024, 1024), Image.LANCZOS)


def on_bg(img, size, scale):
    """The logo scaled to `scale` of a `size` square on the Canva background."""
    canvas = Image.new('RGB', (size, size), BG)
    inner = round(size * scale)
    canvas.paste(img.resize((inner, inner), Image.LANCZOS), ((size - inner) // 2, (size - inner) // 2))
    return canvas


def rounded(img, radius_frac=0.22):
    size = img.size[0]
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=round(size * radius_frac), fill=255)
    out = img.convert('RGBA')
    out.putalpha(mask)
    return out


def glow_alpha(img):
    """White mark whose opacity follows the logo's brightness (for the Android monochrome icon)."""
    lum = img.convert('L').point(lambda v: 0 if v < 40 else min(255, int((v - 40) * 1.6)))
    out = Image.new('RGBA', img.size, (255, 255, 255, 0))
    out.putalpha(lum)
    return out


icon = on_bg(master, 1024, 0.86)                      # iOS/stores: rounded by the system
tile = rounded(on_bg(master, 1024, 0.9))              # in-app and web: our own rounded tile
fg = on_bg(master, 1024, 0.62)                        # Android adaptive: inside the safe zone

icon.save('assets/icon.png')
Image.new('RGB', (1024, 1024), BG).save('assets/android-icon-background.png')
fg.convert('RGBA').save('assets/android-icon-foreground.png')
glow_alpha(fg).save('assets/android-icon-monochrome.png')
tile.resize((512, 512), Image.LANCZOS).save('assets/logo.png')
tile.resize((512, 512), Image.LANCZOS).save('public/logo.png')
tile.resize((48, 48), Image.LANCZOS).save('assets/favicon.png')

# Share image (og:image): the loading-screen ring and ZYNALIVE wordmark, without "Loading…".
share = src2.crop((170, 300, 1830, 1960)).resize((1024, 1024), Image.LANCZOS)
share.save('public/og-image.png')

# Loading screen (Canva page 2): the glowing ring with the Z, without the words (the app writes
# "ZYNALIVE" and "Loading…" itself). Black background, as in Canva.
ring = src2.crop((317, 469, 1677, 1829))  # ring centre about (997, 1149), radius about 0.444 of this square
# Fade everything outside the ring's glow to pure black, so no square edge shows on a black screen.
n = ring.size[0]
mask = Image.new('L', (n, n), 0)
px = mask.load()
for y in range(n):
    for x in range(n):
        r = ((x - n / 2) ** 2 + (y - n / 2) ** 2) ** 0.5 / n
        t = min(1.0, max(0.0, (0.5 - r) / 0.045))
        px[x, y] = int(255 * t * t * (3 - 2 * t))
ring = Image.composite(ring, Image.new('RGB', (n, n), (0, 0, 0)), mask)
ring.resize((600, 600), Image.LANCZOS).save('assets/loading-ring.webp', quality=88)
ring.resize((440, 440), Image.LANCZOS).save('assets/web-splash/loading-ring.webp', quality=80)
ring.resize((1024, 1024), Image.LANCZOS).convert('RGBA').save('assets/splash-icon.png')

# Master copy, so the files can be remade without Canva.
master.save('assets/logo-source.png')
print('logo files written')
