"""Testar Kör! med en storskärm och tre simulerade mobiler över riktig WebRTC (kräver internet för PeerJS förmedling).
Varje mobil hör sin egen röst fullt och grannarnas svagare, som i ett rum. Kör: python3 tests/kor.py [mapp för skärmbilder]"""
import functools, http.server, os, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).parent.parent; SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://localhost:{srv.server_port}/'
BLEED = float(os.environ.get('BLEED', .15))                       # hur mycket av grannens röst som når min mobil
# Mikrofonen byts mot tre oscillatorer, en per person i rummet. __room([[midi, styrka], ...]) ställer in vad mobilen hör.
MIC = '''navigator.mediaDevices.getUserMedia=async c=>{window.asked=c.audio;const a=new AudioContext(),d=a.createMediaStreamDestination();await a.resume();
  const v=[0,1,2].map(()=>{const g=a.createGain();g.gain.value=0;g.connect(d);const o=[1,2,3].map((n,i)=>{const o=a.createOscillator(),k=a.createGain();k.gain.value=[.6,.3,.1][i];o.connect(k);k.connect(g);o.start();return o});return{g,o}});
  window.__room=l=>l.forEach(([m,s],i)=>{v[i].g.gain.value=s*.2;if(m)v[i].o.forEach((o,n)=>o.frequency.value=440*2**((m-69)/12)*(n+1))});return d.stream}'''
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', args=['--autoplay-policy=no-user-gesture-required'])
    def page(url, w, h, mic=False):
        pg = b.new_context(viewport={'width': w, 'height': h}).new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
        if mic: pg.add_init_script(MIC)
        pg.goto(url); return pg
    def shot(pg, name):
        if SHOTS: pg.screenshot(path=str(SHOTS / f'{name}.png'))
    host = page(URL + '#debug', 1280, 800); ev = host.evaluate
    shot(host, 'meny'); host.click('label:has([value=kor])'); host.click('label:has([name=tempo][value="9"])'); host.click('#go')
    host.wait_for_function('__tonfall.K&&__tonfall.K.code', timeout=20000); code = ev('__tonfall.K.code'); shot(host, 'rum-tomt')
    phones, names = [], ['Maja', 'Ali', 'Leo']; ranges = [62, 50, 57]      # olika röstlägen
    def sing(notes):               # notes[i] = midi eller (midi, styrka) eller None
        v = [(n if isinstance(n, tuple) else (n, 1)) if n else (0, 0) for n in notes]
        for i, ph in enumerate(phones): ph.evaluate('v=>__room(v)', [[m, s * (1 if i == j else BLEED)] for j, (m, s) in enumerate(v)])
    def join(i, ph):
        ph.fill('#mName', names[i]); ph.click('#mGo'); ph.wait_for_function('__tonfall.M.view', timeout=20000)
    for i in range(3):
        ph = page(f'{URL}#{code}', 390, 844, True)
        if not i: shot(ph, 'mobil-start')
        phones.append(ph); join(i, ph)
        assert ph.evaluate('asked.autoGainControl') is False
        ph.evaluate('m=>__room([[m,1],[0,0],[0,0]])', ranges[i])
        if not i: ph.wait_for_timeout(500); shot(ph, 'mobil-kalibrering')
        host.wait_for_function(f'__tonfall.K.players[{i}]?.cal>0', timeout=10000); ph.evaluate('__room([[0,0],[0,0],[0,0]])')
    print('rum', code, '| tre anslutna och kalibrerade'); sing([62, 54, 57]); host.wait_for_timeout(400); shot(host, 'rum'); sing([None] * 3)
    host.click('#kgo')
    WAVE = '''()=>{const s=__tonfall.s,w=s.wave;return w&&w.open&&!w.end?w.notes.map(n=>({i:n.own.i,m:s.tonic+n.st,phase:n.phase,s:n.s,held:n.held,ok:n.ok,id:s.G.i})):null}'''
    def wave():
        host.wait_for_function('(' + WAVE + ')()', timeout=20000); return {n['i']: n for n in ev(WAVE)}
    def near(i, m):                # samma ton i spelarens eget röstläge
        while m < ranges[i] - 6: m += 12
        while m > ranges[i] + 6: m -= 12
        return m
    # 1. Fel spelare tar Majas ton
    w = wave(); target = w[0]['m']; sing([None, near(1, target), None]); host.wait_for_timeout(1100); n = ev(WAVE); me = next(x for x in n if x['i'] == 0)
    assert me['phase'] == 'fall' and me['held'] == 0, me; print('fel spelare med samma ton: låst')
    # 2. Båda tar den, men Ali starkare: fortfarande låst
    sing([near(0, target), (near(1, target), 1.6), None]); host.wait_for_timeout(700); me = next(x for x in ev(WAVE) if x['i'] == 0)
    assert me['phase'] == 'fall' and me['s'] == 'block' and me['held'] == 0, me; shot(phones[0], 'mobil-block'); print('annan mobil starkare: låst')
    # 3. Maja själv: låses upp
    sing([near(0, target), None, None]); host.wait_for_timeout(300); shot(phones[0], 'mobil-ton'); shot(host, 'spel')
    host.wait_for_function('__tonfall.s.wave.notes.find(n=>n.own.i===0).ok===true', timeout=3000); print('rätt spelare: upplåst')
    host.wait_for_timeout(120); shot(phones[0], 'mobil-satt'); sing([None] * 3)
    # 4. Ali laddar om sidan mitt i: pausas, samma färg, ingen ny kalibrering
    host.wait_for_function('__tonfall.s.G.i===2&&__tonfall.s.wave?.open', timeout=30000); phones[1].reload()
    host.wait_for_function("__tonfall.s.state==='pause'", timeout=8000); host.wait_for_timeout(200); shot(host, 'tappad'); join(1, phones[1])
    host.wait_for_function("__tonfall.s.state==='play'", timeout=8000)
    assert ev('__tonfall.K.players.length') == 3 and phones[1].evaluate('__tonfall.M.i') == 1 and ev('__tonfall.K.roster.length') == 3; print('tappad mobil: tillbaka i samma färg')
    # 5. Resten av rundan sjunger alla samtidigt, med läckage mellan mobilerna
    before = ev('[__tonfall.s.G.hit,__tonfall.s.G.total]'); last = None
    while ev("__tonfall.s.state") != 'done':
        w = ev(WAVE); want = tuple(near(i, w_['m']) if (w_ := next((x for x in w if x['i'] == i and x['phase'] == 'fall'), None)) else None for i in range(3)) if w else (None,) * 3
        if want != last: sing(want); last = want
        host.wait_for_timeout(60)
    G = ev('[__tonfall.s.G.hit,__tonfall.s.G.total]'); print('hela rundan:', host.inner_text('#rHead'), '| alla samtidigt:', G[0] - before[0], 'av', G[1] - before[1])
    host.wait_for_timeout(700); shot(host, 'resultat'); shot(phones[2], 'mobil-klar')
    assert G[1] == 24 and G[0] - before[0] == G[1] - before[1], G
    # 6. Två och fyra spelare, även med bara tre toner vald: en ton var, alla olika
    for n, scale in ((2, '5'), (4, '3'), (4, '13')):
        x = page(URL, 1280, 800); x.click('label:has([value=kor])'); x.click(f'label:has([name=scale][value="{scale}"])'); x.click('#go'); x.wait_for_function('__tonfall.K&&__tonfall.K.code', timeout=20000)
        x.evaluate('''n=>{for(let i=0;i<n;i++)__tonfall.K.players.push({id:''+i,i,name:'S'+i,cal:.1,m:57,hist:[],last:null,seen:Infinity,live:true,conn:{open:true,send(){}}});document.getElementById('kgo').disabled=false}''', n); x.click('#kgo')
        x.wait_for_function('__tonfall.s.wave?.open', timeout=15000); w = x.evaluate('__tonfall.s.wave.notes.map(n=>[n.own.i,n.st%12])')
        assert len(w) == n and len({a for a, _ in w}) == n and len({t for _, t in w}) == n, w
        if n == 4 and scale == '3': shot(x, 'fyra')
        x.close()
    print('två och fyra spelare: en egen ton var')
    # 7. Fel kod ger ett begripligt fel
    x = page(URL + '#ZZZZ', 390, 844, True); x.fill('#mName', 'Eva'); x.click('#mGo'); x.wait_for_selector('#mErr:not([hidden])', timeout=20000); assert 'Rummet finns inte' in x.inner_text('#mErr'); shot(x, 'mobil-fel')
    b.close()
assert not errors, errors
print('Allt godkänt')
