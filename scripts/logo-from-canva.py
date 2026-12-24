"""Makes every Zynalive logo file from the owner's logo (owner, 24 Dec 2026: "update logo in app and
website both" — the glowing orange Z in two rings).

Usage: python3 -I scripts/logo-from-canva.py [logo.png]
  logo.png: square 1024x1024; defaults to the stored copy, assets/logo-source.png.
"""
import sys
from PIL import Image, ImageDraw, ImageFilter

src = Image.open(sys.argv[1] if len(sys.argv) > 1 else 'assets/logo-source.png').convert('RGB')
BG = src.getpixel((4, 4))


def square(cx, cy, side):
    return src.crop((cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2)).resize((1024, 1024), Image.LANCZOS)


def rounded(img, size):
    img = img.resize((size, size), Image.LANCZOS)
    mask = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), radius=round(size * 4 * 0.22), fill=255)
    out = img.convert('RGBA')
    out.putalpha(mask.resize((size, size), Image.LANCZOS))
    return out


emblem = square(512, 488, 960)   # the whole logo, rings included
mark = square(511, 464, 620)     # tighter, so the Z stays readable at small sizes

emblem.save('assets/icon.png')   # iOS/stores: rounded by the system
rounded(mark, 512).save('assets/logo.png')
rounded(mark, 512).save('public/logo.png')
rounded(mark, 48).save('assets/favicon.png')
emblem.save('public/og-image.png')

# Android adaptive icon: rings kept inside the launcher's mask.
Image.new('RGB', (1024, 1024), BG).save('assets/android-icon-background.png')
fg = Image.new('RGBA', (1024, 1024), BG + (0,))
fg.paste(emblem.resize((740, 740), Image.LANCZOS).convert('RGBA'), (142, 142))
fg.save('assets/android-icon-foreground.png')

# Android monochrome icon: only the bright Z, in white.
z = square(511, 464, 460).convert('L').point(lambda v: max(0, min(255, (v - 90) * 4)))
alpha = Image.new('L', (1024, 1024), 0)
alpha.paste(z.resize((560, 560), Image.LANCZOS), (232, 232))
mono = Image.new('RGBA', (1024, 1024), (255, 255, 255, 0))
mono.putalpha(alpha)
mono.save('assets/android-icon-monochrome.png')

# Splash and loading screen: a round badge, so no square shows on the cream background.
n = emblem.width
big = Image.new('L', (n * 2, n * 2), 0)
ImageDraw.Draw(big).ellipse((16, 16, n * 2 - 17, n * 2 - 17), fill=255)
badge = emblem.convert('RGBA')
badge.putalpha(big.resize((n, n), Image.LANCZOS))
badge.save('assets/splash-icon.png')
badge.resize((600, 600), Image.LANCZOS).save('assets/loading-ring.webp', quality=90)
badge.resize((440, 440), Image.LANCZOS).save('assets/web-splash/loading-ring.webp', quality=82)
print('logo files written')
