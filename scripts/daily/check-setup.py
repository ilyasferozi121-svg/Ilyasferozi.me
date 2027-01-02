"""Exercise the generated offline guide against a simulated daily Drive file."""
from base64 import b64decode
import json
from pathlib import Path
import shutil
import subprocess
import sys

from playwright.sync_api import sync_playwright

folder = Path(__file__).resolve().parent
sys.path.insert(0, str(folder.parent / 'backup'))
from desk_backup import validate

subprocess.run([sys.executable, str(folder / 'build-setup.py'), '--check'], check=True)
result = json.loads(subprocess.check_output(['node', str(folder / 'check-daily.mjs'), '--fixture']))
archive = b64decode(result['bytes'])
page_html = (folder / 'setup.html').read_text()
sources = {'timer': '../publisher/BackupTimer.gs', 'backup': 'DailyBackup.gs', 'manifest': 'appsscript.json'}

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    p = browser.new_page(accept_downloads=True)
    errors = []
    p.on('pageerror', lambda e: errors.append('page error'))
    p.on('request', lambda r: errors.append('network request') if r.url.startswith('http') else None)
    p.set_content(page_html)
    p.set_default_timeout(5000)
    for width in (320, 375, 810, 1160):
        p.set_viewport_size({'width': width, 'height': 780})
        for step in range(1, 6):
            p.locator(f'[data-step="{step}"]').click()
            assert p.locator(f'#step-{step}').is_visible()
            assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    for name, source in sources.items():
        assert p.locator('#'+name+'-source').input_value() == (folder / source).read_text()
    p.locator('[data-step="3"]').click()
    p.locator('#generate-key').click()
    assert p.locator('#generated-key').get_attribute('type') == 'password'
    key = p.locator('#generated-key').input_value()
    assert len(bytes.fromhex(key)) == 32
    with p.expect_download() as saved:
        p.locator('#save-key').click()
    assert saved.value.path().read_text().strip() == key
    p.locator('[data-step="5"]').click()
    damaged = archive[:-1] + bytes([archive[-1] ^ 1])
    for data, test_key in [(damaged, result['key']), (archive, key), (archive, result['key'])]:
        p.locator('#archive').set_input_files({'name': 'example.json.gz.nacl',
                                               'mimeType': 'application/octet-stream', 'buffer': data})
        p.locator('#recovery-key').fill(test_key)
        p.locator('#verify').click()
        valid = data == archive and test_key == result['key']
        p.locator('#restore-result').filter(has_text='verified' if valid else 'failed').wait_for()
        assert p.locator('#export-json').is_disabled()
        if not valid:
            assert p.locator('#export').is_hidden()
            continue
        assert p.locator('#recovery-key').input_value() == ''
        p.locator('#export-allow').check()
        with p.expect_download() as restored:
            p.locator('#export-json').click()
        assert validate(json.loads(restored.value.path().read_bytes())) == result['documents']
    p.locator('#clear').click()
    assert p.locator('#export').is_hidden()
    assert not errors, errors
    browser.close()
print('Offline guide verified at four widths. Daily file recovery matched all synthetic records.')
