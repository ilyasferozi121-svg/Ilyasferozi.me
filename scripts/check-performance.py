"""Measure cold mobile loads on two built sites. Requires Playwright and Chromium."""
import argparse
import gzip
import json
import shutil
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from statistics import median
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


# Only model the signed-out state. Real network traffic and sign-ins are disabled.
FIREBASE = {
    'firebase-app.js': 'export function initializeApp() { return {} }',
    'firebase-auth.js': '''
        export const browserLocalPersistence = localStorage, browserSessionPersistence = sessionStorage;
        export function initializeAuth() { return {currentUser:null, authStateReady:async () => {}} }
        export class GoogleAuthProvider { setCustomParameters() {} }
    ''',
    'firebase-firestore-lite.js': 'export function getFirestore() { return {} }',
}


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_head(self):
        path = Path(self.translate_path(self.path))
        if path.is_dir():
            path /= 'index.html'
        if path.suffix not in {'.html', '.js', '.css', '.svg', '.json'} or not path.is_file():
            return super().send_head()
        body = gzip.compress(path.read_bytes(), compresslevel=6)
        self.send_response(200)
        self.send_header('Content-Type', self.guess_type(str(path)))
        self.send_header('Content-Encoding', 'gzip')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        return BytesIO(body)


@contextmanager
def serve(root):
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(StaticHandler, directory=str(root))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}'
        finally:
            server.shutdown()


def measure(browser, origin, path, detail):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True, service_workers='block')
    page = context.new_page()
    external, errors = [], []

    def handle(route):
        if route.request.url.startswith(origin + '/'):
            return route.continue_()
        url = urlsplit(route.request.url)
        external.append(url.path)
        fixture = FIREBASE.get(Path(url.path).name)
        if url.hostname == 'www.gstatic.com' and fixture:
            return route.fulfill(body=fixture, content_type='text/javascript',
                                 headers={'Access-Control-Allow-Origin': '*'})
        route.abort()

    context.route('**/*', handle)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('response', lambda response: errors.append(response.url) if response.status >= 400 else None)
    cdp = context.new_cdp_session(page)
    cdp.send('Network.enable')
    cdp.send('Network.emulateNetworkConditions', dict(offline=False, latency=150,
             downloadThroughput=200000, uploadThroughput=93750, connectionType='cellular4g'))
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
    page.add_init_script("""
        window.paints = {lcp: 0, shift: 0};
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) {
            paints.lcp = Math.round(e.startTime);
            paints.element = e.url || e.element?.tagName;
          }
        }).observe({type: 'largest-contentful-paint', buffered: true});
        let first = 0, last = 0, total = 0;
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) {
            if (e.hadRecentInput) continue;
            if (!last || e.startTime - last >= 1000 || e.startTime - first >= 5000) {
              first = e.startTime;
              total = 0;
            }
            last = e.startTime;
            total += e.value;
            paints.shift = Math.max(paints.shift, total);
          }
        }).observe({type: 'layout-shift', buffered: true});
    """)
    page.goto(origin + path)
    page.evaluate('document.fonts.ready')
    page.wait_for_load_state('networkidle')
    page.wait_for_timeout(400)
    if path == '/profile/':
        button = page.locator('[data-google-login]')
        assert button.is_visible() and button.is_enabled(), 'Sign-in did not become available'
    sample = page.evaluate("""() => {
        const entries = ['navigation', 'resource'].flatMap(type => performance.getEntriesByType(type))
          .filter(e => e.name.startsWith(location.origin + '/'));
        return {
          fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0),
          ...paints, bytes: entries.reduce((total,e) => total + e.encodedBodySize, 0),
          requests: entries.length, overflow: document.documentElement.scrollWidth > innerWidth,
          resources: entries.map(e => [new URL(e.name).pathname, e.encodedBodySize, Math.round(e.responseEnd)])
        };
    }""")
    context.close()
    resources = sample.pop('resources')
    if detail:
        print(json.dumps(dict(sample, resources=resources, external=external, errors=errors)), flush=True)
    if errors or sample['overflow'] or not sample['lcp'] or not sample['fcp']:
        raise RuntimeError(f'{origin}{path} invalid measurement: {sample}, {errors}')
    return sample, resources, external


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('portfolio', type=Path)
    parser.add_argument('publication', type=Path)
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--detail', action='store_true')
    parser.add_argument('--baseline', action='store_true', help='Report the old build without regression checks')
    args = parser.parse_args()
    if args.runs < 1:
        parser.error('--runs must be positive')
    with sync_playwright() as pw, serve(args.portfolio) as portfolio, serve(args.publication) as publication:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
        print(f'Chromium {browser.version}, medians of {args.runs} cold visits', flush=True)
        for name, origin, path in [('Portfolio', portfolio, '/'), ('Perspectives', publication, '/'),
                                   ('Profile', publication, '/profile/')]:
            samples = []
            for index in range(args.runs):
                sample, resources, external = measure(browser, origin, path, args.detail and index == 0)
                samples.append(sample)
                if not args.baseline:
                    paths = [url for url, _, _ in resources]
                    if name == 'Portfolio':
                        assert len([url for url in paths if url.endswith('.css')]) <= 3, 'Unexpected stylesheets'
                    for url, size, _ in resources:
                        if url.startswith('/assets/perspectives/coast'):
                            assert 0 < size < 100000, f'Unexpected illustration size {size}'
                    assert not any('firebase-firestore' in url for url in external), 'Unexpected database SDK'
                    assert not any('/writing/' in url for url in paths), 'Unexpected editor module'
                    assert sample['shift'] < 0.1, f"Unexpected layout shift on {name}: {sample['shift']}"
            print(name, {key: round(median(s[key] for s in samples), 4)
                         for key in ['fcp', 'lcp', 'shift', 'bytes', 'requests']}, flush=True)
        browser.close()


if __name__ == '__main__':
    main()
