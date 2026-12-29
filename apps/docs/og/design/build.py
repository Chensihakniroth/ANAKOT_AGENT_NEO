#!/usr/bin/env python3
"""Inline the brand mark and the fonts into card.html, writing a self-contained page to $OUT/card.html."""
import base64, os, re, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
FONTS = os.path.join(HERE, '..', 'assets', 'fonts')
UA = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36'}
CSS = 'https://fonts.googleapis.com/css2?family=Oswald:wght@200..700&family=Mona+Sans:wdth,wght@75..125,200..900&family=DM+Mono:wght@400;500&display=block'


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read()


def inline_font(match):
    return 'url(data:font/woff2;base64,' + base64.b64encode(get(match.group(1))).decode() + ')'


css = get(CSS).decode()
latin = '\n'.join(b for b in re.split(r'(?=/\* )', css) if b.startswith('/* latin */'))
faces = re.sub(r'url\((https://[^)]+)\)', inline_font, latin)


def uri(path, mime):
    return f'data:{mime};base64,' + base64.b64encode(open(path, 'rb').read()).decode()


def local_face(family, filename):
    return (f"@font-face{{font-family:'{family}';font-style:normal;font-weight:400;"
            f"font-display:block;src:url({uri(os.path.join(FONTS, filename), 'font/ttf')}) format('truetype')}}")


# The app's display face and its outline twin, the wordmark's letters and their blue echo.
faces += '\n' + local_face('Rostex', 'Rostex-Regular.ttf') + '\n' + local_face('Rostex Outline', 'Rostex-Outline.ttf')


html = open(os.path.join(HERE, 'card.html'), encoding='utf-8').read()
html = html.replace('<style>', '<style>' + faces + '\n', 1)
html = html.replace('__BRAND__', uri(os.path.join(HERE, 'brand-sacrifice.svg'), 'image/svg+xml'))
os.makedirs(OUT, exist_ok=True)
open(os.path.join(OUT, 'card.html'), 'w', encoding='utf-8').write(html)
print('wrote', os.path.join(OUT, 'card.html'))
