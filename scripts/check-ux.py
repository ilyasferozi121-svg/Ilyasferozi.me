"""Exercise the built portfolio offline with Playwright in Chromium or WebKit."""
import argparse
import runpy
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

serve = runpy.run_path(str(Path(__file__).with_name('check-performance.py')))['serve']
PAGES = ['', 'about/', 'research/', 'education/', 'experience/', 'training/',
         'skills/', 'blogs/', 'contact/', '404.html']
WIDTHS = (320, 390, 700, 768, 900, 1024, 1100, 1101, 1201, 1440)


def check_layout(page, origin):
    for path in PAGES:
        page.goto(origin + '/' + path)
        for width in WIDTHS:
            page.set_viewport_size({'width': width, 'height': 844})
            # Check the actual header links as well as the overall page width.
            failures = page.evaluate("""() => {
              const issues = [], root = document.documentElement;
              if (root.scrollWidth > innerWidth + 1) issues.push('page overflow');
              const rect = node => node.getBoundingClientRect();
              const links = [...document.querySelectorAll('header.topbar a, .nav-toggle')]
                .filter(node => node.getClientRects().length);
              links.forEach((node,i) => {
                const box = rect(node);
                if (box.height < 44 || box.right > innerWidth + 1 ||
                    (i && rect(links[i-1]).right > box.left + 1)) issues.push(node.innerText);
              });
              if (links.length !== (innerWidth > 1100 ? 11 : 2)) issues.push('missing navigation');
              return issues;
            }""")
            assert not failures, (path, width, failures)
            if not path:
                assert page.locator('.home-about .home-section-body').is_visible() == (width > 900)
                if width == 390:
                    height = page.evaluate('document.documentElement.scrollHeight')
                    print(f'Mobile home height {height}px')
                    assert height < 7000, 'Check that the portfolio summaries still fit'
            if path == 'contact/':
                first = page.locator('#contact-name').bounding_box()
                assert first['y'] + first['height'] < 760, (width, first)
                if width == 390:
                    print(f'Mobile name input starts at {first["y"]:.0f}px')


def check_large_text(page, origin):
    page.goto(origin + '/')
    for size in [20, 24]:
        page.evaluate("size => document.documentElement.style.fontSize = size + 'px'", size)
        for width in [320, 390, 768, 1101, 1440]:
            page.set_viewport_size({'width': width, 'height': 844})
            expect(page.locator('.nav-toggle')).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width, size)


def check_menu(page, origin):
    page.set_viewport_size({'width': 390, 'height': 844})
    page.goto(origin + '/')
    menu = page.locator('#main-navigation')
    toggle = page.locator('.nav-toggle')
    expect(menu).to_be_hidden()
    toggle.tap()
    expect(toggle).to_have_accessible_name('Close')
    expect(menu.locator('a[aria-current=page]')).to_have_text('Home')
    assert menu.locator('a').evaluate_all('links => links.every(a=>a.getBoundingClientRect().height >= 44)')
    page.touchscreen.tap(160, 700)
    expect(menu).to_be_hidden()
    expect(toggle).to_be_focused()
    expect(toggle).to_have_accessible_name('Menu')
    page.keyboard.press('Enter')
    page.keyboard.press('Tab')
    expect(menu.locator('a').first).to_be_focused()
    page.keyboard.press('Escape')
    expect(toggle).to_be_focused()
    expect(menu).to_be_hidden()
    page.set_viewport_size({'width': 320, 'height': 480})
    toggle.tap()
    menu.get_by_role('link', name='Contact').tap()
    expect(page).to_have_url(origin + '/contact/')
    toggle.tap()
    page.set_viewport_size({'width': 1101, 'height': 740})
    expect(menu).to_be_visible()
    expect(toggle).to_have_attribute('aria-expanded', 'false')
    page.set_viewport_size({'width': 768, 'height': 900})
    expect(menu).to_be_hidden()


def check_sections(page, origin):
    for width in (320, 768):
        page.set_viewport_size({'width': width, 'height': 844})
        page.goto(origin + '/')
        toggles = page.locator('.preview-toggle')
        expect(toggles).to_have_count(6)
        for toggle in toggles.all():
            target = page.locator('#' + toggle.get_attribute('aria-controls'))
            expect(target).to_be_hidden()
            toggle.tap()
            expect(target).to_be_visible()
            expect(toggle).to_have_attribute('aria-expanded', 'true')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            toggle.press('Space')
            expect(target).to_be_hidden()
        page.locator('[data-filter=writing]').tap()
        expect(page.locator('.home-research')).to_be_hidden()
        page.evaluate("location.hash = 'research'")
        expect(page.locator('.home-research')).to_be_visible()
        expect(page.locator('[data-filter=all]')).to_have_attribute('aria-pressed', 'true')
        page.emulate_media(media='print')
        expect(page.locator('.home-about .home-section-body')).to_be_visible()
        page.emulate_media(media='screen')
        page.goto(origin + '/training/')
        page.locator('a[href="#programmes"]').first.tap()
        top = page.locator('#programmes').bounding_box()['y']
        header = page.locator('.topbar').bounding_box()['height']
        assert header <= top <= header + 35, (width, top, header)


def check_contact(page, origin):
    # Simulate verification and delivery, including an ambiguous network failure.
    attempts, submissions = [], []
    headers = {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type'}

    def service(route):
        if route.request.method == 'OPTIONS':
            return route.fulfill(status=204, headers=headers)
        if route.request.method == 'GET':
            attempts.append(True)
            return route.fulfill(status=503 if len(attempts) == 1 else 200,
                                 json={'sitekey': 'test'}, headers=headers)
        submissions.append(route.request.post_data_json)
        return route.fulfill(json={'success': len(submissions) == 2}, headers=headers)

    page.route('https://contact.ilyasferozi.me/submit', service)
    page.route('https://challenges.cloudflare.com/turnstile/**', lambda r: r.fulfill(
        content_type='text/javascript', body="""
        window.turnstile = {
          render(container, config) { window.widget = config; return 1; },
          remove() { document.querySelector('#contact-verification').replaceChildren(); }, reset() {}
        };
        """))
    page.set_viewport_size({'width': 390, 'height': 844})
    page.goto(origin + '/contact/')
    retry = page.get_by_role('button', name='Retry verification')
    submit = page.locator('#contact-submit')
    status = page.locator('#contact-status')
    message = page.locator('#contact-message')
    expect(submit).to_be_disabled()
    expect(retry).to_be_visible()
    for key, value in [('name', 'Example'), ('email', 'person@example.org'), ('message', 'Test message')]:
        field = page.locator('#contact-' + key)
        assert field.evaluate('el => parseFloat(getComputedStyle(el).fontSize) >= 16')
        field.fill(value)
    retry.tap()
    page.wait_for_function('!!window.widget')
    # A delayed compact widget must not push the submit button down.
    y = submit.bounding_box()['y']
    page.locator('#contact-verification').evaluate('''el => {
        const box = document.createElement('div');
        box.style.cssText = 'width:164px;height:144px';
        el.append(box);
    }''')
    assert abs(y - submit.bounding_box()['y']) < 1
    page.evaluate("widget.callback('first')")
    expect(submit).to_be_enabled()
    page.evaluate("widget['expired-callback']()")
    expect(submit).to_be_disabled()
    expect(page.locator('#verification-status')).to_contain_text('expired')
    page.evaluate('delete window.widget')
    retry.tap()
    page.wait_for_function('!!window.widget')
    page.evaluate("widget.callback('second')")
    submit.tap()
    expect(status).to_contain_text('still here')
    expect(message).to_have_value('Test message')
    page.evaluate("widget.callback('third')")
    submit.tap()
    expect(status).to_contain_text('accepted for delivery')
    expect(message).to_have_value('')
    expect(submit).to_be_disabled()
    assert len(submissions) == 2 and submissions[0]['id'] == submissions[1]['id']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('portfolio', type=Path)
    parser.add_argument('--browser', choices=['chromium', 'webkit'], default='chromium')
    args = parser.parse_args()
    with sync_playwright() as pw, serve(args.portfolio) as origin:
        if args.browser == 'webkit':
            browser = pw.webkit.launch(executable_path=pw.webkit.executable_path)
        else:
            browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
        errors = []
        for scripting in (True, False):
            page = browser.new_page(viewport={'width': 320, 'height': 568}, has_touch=True,
                                    reduced_motion='reduce', java_script_enabled=scripting,
                                    service_workers='block')
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
            if scripting:
                check_layout(page, origin)
                check_large_text(page, origin)
                check_menu(page, origin)
                check_sections(page, origin)
                check_contact(page, origin)
            else:
                page.goto(origin + '/')
                expect(page.locator('.nav-toggle')).to_be_hidden()
                expect(page.locator('#main-navigation a').last).to_be_visible()
                expect(page.locator('.home-about .home-section-body')).to_be_visible()
            page.close()
        browser.close()
        assert not errors, errors
    print('Responsive layout, menu, keyboard, print, section, contact and no-script checks passed.')


if __name__ == '__main__':
    main()
