"""Records the demo video by driving the real page.

    python tools/record-demo.py      (needs Playwright, then ffmpeg for the mp4)

Captions are written to media/raw/captions.json and burned in by
tools/make-video.sh. Only offline features are shown, so every number on
screen comes from the app itself.
"""
import time, glob, os, shutil, json, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1440, 900

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_address[1]}/index.html'

WETTEST = """() => {
 const {session, camera} = window.lastSip.views.bin.probe(); const w = session.world; let best=null;
 for (const b of w.bodies) { if (b.def.family!=='paper') continue;
   let bp=b.start; for (let p=b.start;p<b.start+b.count;p++) if (w.water[p]>w.water[bp]) bp=p;
   if (!best || w.water[bp]>best.v) best={v:w.water[bp], x:w.x[bp]*camera.scale+camera.ox, y:w.y[bp]*camera.scale+camera.oy}; }
 const r=document.querySelector('.scene').getBoundingClientRect(); return {x:best.x+r.left, y:best.y+r.top};
}"""
TOSCREEN = """([x,y]) => { const {camera}=window.lastSip.views.bin.probe(); const r=document.querySelector('.scene').getBoundingClientRect(); return {x:x*camera.scale+camera.ox+r.left, y:y*camera.scale+camera.oy+r.top}; }"""

raw = os.path.join(ROOT, 'media', 'raw')
shutil.rmtree(raw, ignore_errors=True)
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': W, 'height': H}, locale='en-GB', timezone_id='Asia/Dhaka',
                        service_workers='block', record_video_dir=raw, record_video_size={'width': W, 'height': H})
    pg = ctx.new_page()
    t0 = time.time()
    captions = []
    def cap(text):
        now = time.time() - t0
        if captions and captions[-1][2] is None: captions[-1][2] = now
        captions.append([now, text, None])
    mode = lambda: pg.evaluate("() => window.lastSip.views.bin.probe().mode")
    def wait_mode(name, limit=40):
        for _ in range(limit * 4):
            if mode() == name: return
            time.sleep(0.25)
    def smooth_to(sel, offset=80):
        pg.evaluate(f"() => window.scrollTo({{top: document.querySelector('{sel}').getBoundingClientRect().top + scrollY - {offset}, behavior: 'smooth'}})")

    pg.goto(URL)
    time.sleep(1.5)
    cap('A shared bin. Some cups still have tea in them.')
    time.sleep(6.5)
    cap('The tea runs down and soaks the paper below it.')
    time.sleep(5.5)
    cap('Wet paper cannot be sold. The big number is what still can.')
    time.sleep(5)

    cap('Throw things in yourself, and tip them over the pile.')
    box = pg.locator('.tray button[data-type="cup"]').bounding_box()
    pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + 18)
    pg.mouse.down()
    start = pg.evaluate(TOSCREEN, [300, 330])
    for i in range(1, 26):
        pg.mouse.move(box['x'] + box['width'] / 2 + (start['x'] - box['x']) * i / 25, box['y'] + 18 + (start['y'] - box['y'] - 18) * i / 25)
        time.sleep(0.03)
    time.sleep(0.4)
    for i in range(18):
        pg.mouse.wheel(0, 120); time.sleep(0.07)
    time.sleep(1.6)
    pg.mouse.up()
    time.sleep(3.5)

    cap('Tap a stain to see which cup made it.')
    t = pg.evaluate(WETTEST)
    pg.mouse.move(t['x'], t['y']); time.sleep(0.4)
    pg.mouse.click(t['x'], t['y'])
    time.sleep(4)
    if pg.locator('[data-card-act="source"]').count():
        pg.locator('[data-card-act="source"]').first.click()
        time.sleep(3)
    if pg.locator('[data-card-act="replay"]').count():
        cap('Replay the same bin, with only that cup poured out first.')
        pg.locator('[data-card-act="replay"]').click()
        wait_mode('compare')
        time.sleep(3)
        cap('Hold to flip between the two.')
        hb = pg.locator('[data-card-act="hold"]').bounding_box()
        pg.mouse.move(hb['x'] + hb['width'] / 2, hb['y'] + hb['height'] / 2)
        for _ in range(2):
            pg.mouse.down(); time.sleep(1.2); pg.mouse.up(); time.sleep(1.2)
        pg.locator('[data-card-act="back"]').click()
        time.sleep(0.8)

    cap('Rain soaks paper too. An open bin catches 160 ml for every mm.')
    pg.locator('[data-act="rain"]').click(); time.sleep(1.4)
    pg.locator('[data-rain="3"]').click()
    time.sleep(6)
    cap('On collection day the buyer only takes paper that is dry enough.')
    pg.locator('[data-act="weigh"]').click()
    wait_mode('slip')
    time.sleep(1)
    cap('The slip says what you get, and what cost you most.')
    time.sleep(4.5)
    lid = pg.locator('[data-slip-act="replay"]')
    if lid.count():
        cap('Same bin again, with only that one thing changed.')
        lid.click()
        wait_mode('compare')
        time.sleep(4)
        pg.locator('[data-card-act="back"]').click()
        time.sleep(0.6)

    cap('It speaks Bangla and English, and 52 currencies.')
    pg.locator('[data-slip-act="again"]').click()
    pg.locator('.locale').click(); time.sleep(1)
    pg.locator('.settings input[value="bn"] + span').click(); time.sleep(1.6)
    pg.select_option('.settings select[name="currency"]', 'INR'); time.sleep(1.4)
    pg.locator('.settings [type="submit"]').click(); time.sleep(3)
    pg.locator('.locale').click(); time.sleep(0.6)
    pg.locator('.settings input[value="en"] + span').click(); time.sleep(0.6)
    pg.select_option('.settings select[name="currency"]', 'BDT'); time.sleep(0.6)
    pg.locator('.settings [type="submit"]').click(); time.sleep(0.6)

    cap('Find the fix runs every option on the same twelve days of rubbish.')
    pg.evaluate("() => window.lastSip.store.set({ rainMm: 2 })")
    pg.goto(URL + '#/fix')
    time.sleep(3)
    smooth_to('[data-setup] .run', 140)
    time.sleep(3)
    cap('Each small bin is one day. Orange is paper too wet to sell.')
    time.sleep(3)
    fast = [time.time() - t0]
    for _ in range(320):
        if not pg.evaluate("() => window.lastSip.views.fix.probe().running"): break
        time.sleep(0.25)
    fast += [time.time() - t0 - 1, 4]  # played four times faster in the video
    time.sleep(0.5)
    cap('It only recommends a fix when the gain is clear.')
    smooth_to('[data-verdict]', 90)
    time.sleep(6)

    cap('Turn the result into a poster for the bin, in twelve languages.')
    pg.goto(URL + '#/act'); time.sleep(2)
    smooth_to('#poster', 70); time.sleep(2)
    pg.locator('[data-poster] input[name="link"]').click()
    pg.keyboard.type('https://lastsip.example/', delay=40)
    time.sleep(1)
    for lang in ['bn', 'hi', 'ar', 'es']:
        pg.select_option('[data-poster] select', lang); time.sleep(1.5)
    cap('A year of dry paper, in money, trees and water.')
    smooth_to('#year', 70); time.sleep(4)

    cap('Count your own bin, or snap a photo when you have data.')
    pg.goto(URL + '#/live'); time.sleep(1.5)
    smooth_to('#scan', 70); time.sleep(1.5)
    for item, n in [('cup', 4), ('news', 2)]:
        for _ in range(n):
            pg.locator(f'[data-item="{item}"][data-step="1"]').click(); time.sleep(0.25)
    time.sleep(1)
    cap('Then fill a bin just like yours.')
    pg.locator('[data-live="fill"]').click()
    time.sleep(8)

    cap('Check it on a real bin with a scale, a jug and two weeks.')
    pg.goto(URL + '#/kit'); time.sleep(1.5)
    for sel, val in [('cups', '12'), ('jug', '310'), ('dry', '4'), ('wet', '10.8')]:
        pg.locator(f'[data-audit="{sel}"]').click(); pg.keyboard.type(val, delay=80); time.sleep(0.3)
    time.sleep(3)
    cap('Works offline, installs as an app, no account and no tracking.')
    pg.goto(URL + '#/method'); time.sleep(1.5)
    for _ in range(3):
        pg.mouse.wheel(0, 520); time.sleep(0.9)
    cap('Last Sip. Pour it out before you throw it in.')
    pg.goto(URL); time.sleep(5)
    captions[-1][2] = time.time() - t0
    ctx.close(); b.close()
server.shutdown()
json.dump(captions, open(os.path.join(raw, 'captions.json'), 'w'), indent=1)
json.dump([fast], open(os.path.join(raw, 'fast.json'), 'w'))
print(glob.glob(os.path.join(raw, '*.webm')))
