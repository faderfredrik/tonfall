"""Bygger index.html av src.html med typsnitten inbäddade. Kör: python3 build.py"""
import base64
from pathlib import Path
R = Path(__file__).parent
def face(family, file, weight, style='normal'):
    data = base64.b64encode((R / 'fonts' / file).read_bytes()).decode()
    return ("@font-face{font-family:'%s';font-style:%s;font-weight:%s;font-display:swap;"
            "src:url(data:font/woff2;base64,%s) format('woff2')}" % (family, style, weight, data))
css = '\n'.join([
    face('Familjen Grotesk', 'familjen-grotesk-latin-wght-normal.woff2', '400 700'),
    face('Bodoni Moda', 'bodoni-moda-latin-wght-normal.woff2', '400 900'),
    face('Bodoni Moda', 'bodoni-moda-latin-wght-italic.woff2', '400 900', 'italic'),
])
(R / 'index.html').write_text((R / 'src.html').read_text(encoding='utf-8').replace('/*FONTS*/', css), encoding='utf-8')
print('index.html klar')
