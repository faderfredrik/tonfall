"""Spelar en hel runda i varje läge med musen, och kalibrerar med en syntetisk ton som mikrofon.
Kräver: pip install playwright, samt Google Chrome. Kör: python3 tests/smoke.py
Ett eller flera lägen för sig: python3 tests/smoke.py see ear"""
import math, struct, sys, tempfile, wave
from pathlib import Path
from playwright.sync_api import sync_playwright
URL = (Path(__file__).parent.parent / 'index.html').resolve().as_uri()
wav = Path(tempfile.mkdtemp()) / 'hum.wav'; sr = 48000; hz = 146.83   # D3
with wave.open(str(wav), 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
    w.writeframes(b''.join(struct.pack('<h', int(9000 * (.6 * math.sin(2 * math.pi * hz * i / sr) + .3 * math.sin(4 * math.pi * hz * i / sr)))) for i in range(sr * 4)))
STATE = '''(()=>{const s=__tonfall.s,w=s.wave;if(s.state!='play')return null;
  const l=(w?w.notes:s.note?[s.note]:[]).filter(n=>n.phase=='fall').sort((a,b)=>b.p-a.p);return l[0]?__tonfall.xOf(l[0].st):0})()'''
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        f'--use-file-for-fake-audio-capture={wav}', '--autoplay-policy=no-user-gesture-required'])
    def page():
        pg = b.new_page(viewport={'width': 1280, 'height': 800}); pg.on('pageerror', lambda e: errors.append(str(e))); pg.goto(URL); return pg
    pg = page(); title = pg.inner_text('h1'); pg.click('#go')
    pg.wait_for_function("__tonfall.s.state==='play'", timeout=30000)
    tonic = pg.evaluate('__tonfall.s.tonic'); print(title, '| mikrofon: grundton', tonic); assert tonic == 48; pg.close()
    for mode in sys.argv[1:] or ('see', 'ear', 'int', 'tri'):
        pg = page(); pg.click(f'label:has([value={mode}])'); pg.click('label:has([name=tips][value=on])'); pg.click('label:has([name=tempo][value="4"])')
        pg.click('#goMouse'); pg.mouse.move(640, 400); pg.mouse.down()
        while (x := pg.evaluate(STATE)) is not None:
            if x: pg.mouse.move(x + 3, 400)
            pg.wait_for_timeout(40)
        pg.mouse.up(); head = pg.inner_text('#rHead'); print(mode, head)
        hit, total = head.split()[0], head.split()[2]; assert hit == total; pg.close()
    b.close()
assert not errors, errors
print('Allt godkänt')
