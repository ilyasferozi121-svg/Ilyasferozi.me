"""Check the private pitch builder against a standalone Jekyll build or export."""
from pathlib import Path
import shutil
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from export import ORIGIN, PORTFOLIO


def check(browser, site):
    site = Path(site).resolve()
    publication = site / "perspectives" if (site / "perspectives/publish").is_dir() else site
    url = ORIGIN + "/publish/?topic=maritime-security#pitch-builder"
    contact = PORTFOLIO + "/contact/?topic=pitch"

    def serve(route):
        request = urlsplit(route.request.url)
        root = publication if request.path == "/publish/" else site
        path = (root / request.path.lstrip("/")).resolve()
        if path.is_dir():
            path /= "index.html"
        if request.hostname == urlsplit(ORIGIN).hostname and path.is_relative_to(site) and path.is_file():
            return route.fulfill(path=path)
        route.abort()

    page = browser.new_page(viewport={"width": 320, "height": 720})
    page.route("**/*", serve)
    page.goto(url)
    topic = page.locator("#pitch-topic")
    question = page.locator("#pitch-question")
    preview = page.locator("#pitch-preview")
    copy = page.locator("#pitch-copy")
    download = page.locator("#pitch-download")
    expect(topic).to_have_value("maritime-security")
    example = topic.locator("option:checked").get_attribute("data-question")
    assert example
    expect(question).to_have_text(example)
    expect(copy).to_be_disabled()
    expect(download).to_be_disabled()

    # After loading the page even a successful copy or export must stay local.
    page.evaluate("document.fonts.ready")
    requests = []
    page.on("request", lambda request: requests.append(request.url))
    storage = "JSON.stringify([localStorage,sessionStorage])"
    before = page.evaluate(storage)
    fields = {"title": "What happens upstream?", "idea": "One question.\nA second line.",
              "sources": "Interviews in بلوچستان", "format": "Essay, 900 words, English"}
    for field, text in fields.items():
        page.locator("#pitch-" + field).fill(text)
    topic.select_option("environment-climate")
    expect(question).not_to_have_text(example)
    pitch = "\n\n".join(["Environment & Climate", *fields.values()])
    expect(preview).to_have_value(pitch)
    page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>window.copied=t}})")
    copy.click()
    assert page.evaluate("window.copied") == pitch
    with page.expect_download() as pending:
        download.click()
    assert pending.value.suggested_filename == "perspectives-pitch.txt"
    assert pending.value.path().read_text() == pitch
    page.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(); }")
    copy.click()
    expect(preview).to_be_focused()
    assert preview.evaluate("el => el.value.slice(el.selectionStart, el.selectionEnd)") == pitch
    expect(page.locator(".pitch-sheet a")).to_have_attribute("href", contact)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.url == url and page.evaluate(storage) == before and not requests, requests
    page.goto(ORIGIN + "/publish/?topic=unknown#pitch-builder")
    expect(topic).to_have_value("")
    expect(preview).to_have_value("")
    page.close()

    static = browser.new_page(java_script_enabled=False)
    static.route("**/*", serve)
    static.goto(url)
    expect(static.locator("#pitch-workspace")).to_be_hidden()
    expect(static.locator("#pitch-outline a")).to_be_visible()
    expect(static.locator("#pitch-outline a")).to_have_attribute("href", contact)
    static.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        check(browser, sys.argv[1])
        browser.close()
        print("Passed private pitch editing, topic, clipboard, export and fallback checks.")
