"""Browser checks for Last Sip. Needs Python with Playwright:

    pip install playwright && playwright install chromium
    python tests/browser.py

Starts a small local server, opens every page on a laptop and a phone size,
fakes the online services so the Live page can be checked without a
connection, and checks that the page keeps working offline.
"""
import json, os, sys, threading, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get('SHOTS', '')
failures = []

def check(ok, what):
    print(('  ok   ' if ok else '  FAIL ') + what)
    if not ok:
        failures.append(what)

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

def serve():
    handler = functools.partial(Quiet, directory=ROOT)
    server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server

WEATHER = {'current': {'temperature_2m': 28.4, 'relative_humidity_2m': 82},
           'daily': {'time': ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'],
                     'precipitation_sum': [3.2, 0, 11.5, 0.4, 0], 'precipitation_probability_max': [80, 10, 95, 30, 0],
                     'temperature_2m_max': [30, 29, 27, 29, 30]}}
GEO = {'results': [{'name': 'Dhaka', 'admin1': 'Dhaka Division', 'country': 'Bangladesh', 'latitude': 23.7104, 'longitude': 90.40744}]}
OSM = {'elements': [
    {'type': 'node', 'id': 1, 'lat': 23.715, 'lon': 90.41, 'tags': {'shop': 'scrap_yard', 'name': 'Rahim Bhangari <script>', 'phone': '+880 1711 000000'}},
    {'type': 'node', 'id': 2, 'lat': 23.70, 'lon': 90.395, 'tags': {'amenity': 'recycling', 'recycling:paper': 'yes', 'name': 'Paper point'}},
]}
RATES = {'result': 'success', 'time_last_update_unix': 1765238400, 'rates': {'USD': 1, 'BDT': 122.5, 'EUR': 0.91, 'INR': 92.1, 'JPY': 158.2}}
COCO = """window.cocoSsd = { load: async () => ({ detect: async () => [
  { class: 'cup', score: 0.92, bbox: [20, 20, 120, 140] },
  { class: 'cup', score: 0.81, bbox: [200, 30, 110, 130] },
  { class: 'bottle', score: 0.77, bbox: [360, 10, 80, 200] },
  { class: 'book', score: 0.6, bbox: [40, 220, 300, 90] } ] }) };"""

def fake_network(ctx):
    ctx.route('**/geocoding-api.open-meteo.com/**', lambda r: r.fulfill(json=GEO))
    ctx.route('**/api.open-meteo.com/**', lambda r: r.fulfill(json=WEATHER))
    ctx.route('**/overpass*/**', lambda r: r.fulfill(json=OSM))
    ctx.route('**/open.er-api.com/**', lambda r: r.fulfill(json=RATES))
    # The real recogniser is downloaded from a CDN and checked by hash; here a
    # stand-in with the same shape is put in place before the page loads.
    ctx.add_init_script(COCO)

def shot(page, name, full=False):
    if OUT:
        page.screenshot(path=os.path.join(OUT, name + '.png'), full_page=full)

def run(base):
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for size, opts in [('laptop', dict(viewport={'width': 1440, 'height': 900})),
                           ('phone', dict(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True, has_touch=True))]:
            print(size)
            # Service workers are checked on their own below; here they would hide the fakes.
            ctx = browser.new_context(locale='en-GB', timezone_id='Asia/Dhaka', service_workers='block', **opts)
            fake_network(ctx)
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            page.goto(base + 'index.html')
            page.wait_for_timeout(2500)
            check(page.evaluate('window.lastSip.store.get().currency') == 'BDT', 'currency guessed from the clock')
            for view in ['fix', 'live', 'act', 'kit', 'method', '']:
                page.goto(base + 'index.html#/' + view)
                page.wait_for_timeout(600)
                width = page.evaluate('document.documentElement.scrollWidth')
                check(width <= page.viewport_size['width'], f'#{view or "bin"} has no sideways scroll ({width})')

            # The bin: rain, weigh, the slip, and a replay with a lid.
            page.goto(base + 'index.html#/')
            page.wait_for_timeout(3000)
            page.click('[data-act="rain"]')
            page.click('[data-rain="3"]')
            page.wait_for_timeout(4000)
            kinds = page.evaluate('window.lastSip.views.bin.probe().session.world.sources.map(s => s.kind)')
            check('rain' in kinds, 'rain falls into the bin')
            page.click('[data-act="weigh"]')
            page.wait_for_selector('[data-slip-act="again"]', timeout=30000)
            shot(page, f'{size}-slip')
            bins = page.evaluate('window.lastSip.store.get().bins.length')
            check(bins == 1, 'the weighed bin is remembered')
            replay = page.query_selector('[data-slip-act="replay"]')
            if replay:
                replay.click()
                page.wait_for_selector('[data-card-act="back"]', timeout=40000)
                check(True, 'the worst spill replays')
                page.click('[data-card-act="back"]')

            # Settings: language, currency, units, theme.
            page.click('.locale')
            page.click('.settings input[value="bn"] + span')
            page.select_option('.settings select[name="currency"]', 'EUR')
            page.click('.settings input[value="us"] + span')
            page.click('.settings input[value="dark"] + span')
            page.click('.settings [type="submit"]')
            page.wait_for_timeout(400)
            check(page.evaluate('document.documentElement.lang') == 'bn', 'the page turns Bangla')
            check('€' in page.inner_text('[data-out="kept"]'), 'money shows in euros')
            check(page.evaluate('document.documentElement.dataset.theme') == 'dark', 'night theme')
            shot(page, f'{size}-bin-bn-dark')

            # Live, with the online services faked.
            page.goto(base + 'index.html#/live')
            page.fill('[data-town] input', 'Dhaka')
            page.click('[data-town] [type="submit"]')
            page.click('[data-town-pick="0"]')
            page.click('[data-live="weather"]')
            page.wait_for_selector('.days li')
            check(len(page.query_selector_all('.days li')) == 5, 'the forecast shows five days')
            page.click('[data-live="nearby"]')
            page.wait_for_selector('.places-list li')
            names = page.inner_text('.places-list')
            check('<script>' in names and page.query_selector('.places-list script') is None, 'map names are shown as text, never run')
            page.click('[data-buyer-pick="0"]')
            check('Rahim' in page.evaluate('window.lastSip.store.get().buyer.name'), 'a nearby dealer becomes my buyer')
            page.click('[data-live="rates"]')
            page.wait_for_timeout(500)
            check(page.evaluate('window.lastSip.store.get().rates.table.BDT') == 122.5, 'live exchange rates are kept')
            page.set_input_files('[data-photo]', os.path.join(ROOT, 'assets/app/icon-512.png'))
            page.wait_for_function("document.querySelector('[data-scan-status]').textContent.length > 12 && !document.querySelector('#scan').classList.contains('looking')", timeout=10000)
            counts = page.evaluate("[...document.querySelectorAll('.count-row output')].map(o => o.textContent)")
            check(counts[0] in ('2', '২') and counts[1] in ('1', '১'), f'the photo fills in the counts {counts[:2]}')
            shot(page, f'{size}-live', True)
            page.click('[data-live="use-rain"]')
            page.wait_for_timeout(500)
            check(page.evaluate('window.lastSip.store.get().rainMm') == 3, 'the forecast goes into the comparison')
            check(page.query_selector('tr[data-id="lid"]') is not None, 'a lid is offered when it rains')
            page.wait_for_function('!window.lastSip.views.fix.probe().running && window.lastSip.views.fix.probe().trials.length > 0', timeout=180000)
            check(page.evaluate('window.lastSip.store.get().result') is not None, 'the comparison is saved')
            shot(page, f'{size}-fix', True)

            # Act: poster in a right-to-left language.
            page.goto(base + 'index.html#/act')
            page.fill('[data-poster] input[name="link"]', 'https://example.org/last-sip/')
            page.select_option('[data-poster] select', 'ar')
            page.wait_for_timeout(500)
            shot(page, f'{size}-act', True)
            check(page.evaluate("document.querySelector('[data-poster-canvas]').width") == 1240, 'the poster is A4 at print size')

            check(not errors, 'no errors in the page' + (': ' + ' | '.join(errors[:3]) if errors else ''))
            ctx.close()

        # Offline after one visit, from the service worker.
        print('offline')
        ctx = browser.new_context()
        page = ctx.new_page()
        page.goto(base + 'index.html')
        page.wait_for_function('navigator.serviceWorker && navigator.serviceWorker.controller !== null || new Promise(r => navigator.serviceWorker.ready.then(() => setTimeout(r, 300)))', timeout=15000)
        page.reload()
        page.wait_for_timeout(800)
        ctx.set_offline(True)
        page.reload()
        page.wait_for_timeout(1500)
        check(page.evaluate('!!window.lastSip'), 'opens again with no connection')
        page.goto(base + 'index.html#/live')
        page.wait_for_timeout(300)
        check('Offline' in page.inner_text('[data-net]'), 'the Live page says it is offline')
        ctx.close()
        browser.close()

if __name__ == '__main__':
    server = serve()
    run(f'http://127.0.0.1:{server.server_address[1]}/')
    server.shutdown()
    print('all passed' if not failures else f'{len(failures)} failed')
    sys.exit(1 if failures else 0)
