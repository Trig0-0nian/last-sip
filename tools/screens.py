"""Takes the screenshots in docs/screens.  python tools/screens.py"""
import os, time, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'screens')
os.makedirs(OUT, exist_ok=True)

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

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, locale='en-GB', timezone_id='Asia/Dhaka', service_workers='block')
    pg = ctx.new_page()
    pg.goto(URL); time.sleep(21)
    pg.screenshot(path=os.path.join(OUT, '1-bin.png'))
    t = pg.evaluate(WETTEST); pg.mouse.click(t['x'], t['y']); time.sleep(1.2)
    pg.screenshot(path=os.path.join(OUT, '2-trace.png'))
    pg.keyboard.press('Escape')
    pg.locator('[data-act="rain"]').click(); pg.locator('[data-rain="1"]').click(); time.sleep(6)
    pg.locator('[data-act="weigh"]').click()
    pg.wait_for_selector('[data-slip-act="again"]', timeout=40000)
    pg.evaluate('window.scrollTo(0, 0)'); time.sleep(1.2)
    pg.screenshot(path=os.path.join(OUT, '3-slip.png'))
    pg.evaluate("() => window.lastSip.store.set({ rainMm: 2 })")
    pg.goto(URL + '#/fix')
    pg.wait_for_function('!window.lastSip.views.fix.probe().running && window.lastSip.views.fix.probe().trials.length > 0', timeout=300000)
    pg.evaluate("() => window.scrollTo(0, document.querySelector('[data-verdict]').getBoundingClientRect().top + scrollY - 90)"); time.sleep(0.8)
    pg.screenshot(path=os.path.join(OUT, '4-fix.png'))
    pg.goto(URL + '#/act'); time.sleep(1)
    pg.fill('[data-poster] input[name="link"]', 'https://lastsip.example/')
    pg.select_option('[data-poster] select', 'bn'); time.sleep(0.8)
    pg.evaluate("() => window.scrollTo(0, document.querySelector('#year').getBoundingClientRect().top + scrollY - 70)"); time.sleep(0.6)
    pg.screenshot(path=os.path.join(OUT, '5-act.png'))
    pg.goto(URL + '#/live'); time.sleep(1)
    pg.screenshot(path=os.path.join(OUT, '6-live.png'))
    ctx.close()

    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                        locale='bn-BD', timezone_id='Asia/Dhaka', service_workers='block')
    pg = ctx.new_page()
    pg.goto(URL); time.sleep(16)
    pg.screenshot(path=os.path.join(OUT, '7-phone-bangla.png'))
    ctx.close(); b.close()
server.shutdown()
print(sorted(os.listdir(OUT)))
