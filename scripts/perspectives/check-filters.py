"""Run from the repository root with Bundler, Python Playwright and Chromium."""
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from export import ORIGIN


def build(base, empty=False):
    source, site = base / "source", base / "site"
    for name in ("_data", "_includes", "_layouts", "perspectives", "assets"):
        shutil.copytree(name, source / name)
    posts = source / "_posts"
    posts.mkdir()
    # Overlapping labels distinguish tag intersection from union and test
    # exact matches for punctuation that slugification would strip.
    fixtures = [
        ("personal", None, ["Portfolio only"]),
        ("retained", None, ["Coastal Cities", "Water"]),
        ("historical", "Retired domain", ["Water", "X" * 100]),
        ("inland", "Environment & Climate", ["coastal   cities", "C#"]),
        ("estuary", "Environment & Climate", ["Coastal Cities", "Water", "C++"]),
    ]
    for day, (slug, domain, tags) in enumerate([] if empty else fixtures, 1):
        data = dict(layout="post", title=slug, tags=tags)
        if domain:
            data.update(domain=domain, author_handle="writer")
        elif slug == "retained":
            data.update(author_credit="Former author")
        fields = "\n".join(key + ": " + json.dumps(value) for key, value in data.items())
        (posts / f"2024-01-{day:02}-{slug}.html").write_text(f"---\n{fields}\n---\n<p>Example.</p>")
    config = f"{Path('_config.yml').resolve()},{Path('scripts/perspectives/standalone.yml').resolve()}"
    subprocess.run(["bundle", "exec", "jekyll", "build", "--destination", site, "--config", config],
                   check=True, cwd=source, env={**os.environ, "BUNDLE_GEMFILE": str(Path("Gemfile").resolve())})
    return site


def check(browser, base, empty=False):
    site = build(base, empty)

    def serve(route):
        url = urlsplit(route.request.url)
        folder = site / "perspectives" if url.path.startswith(("/articles/", "/topics/")) else site
        path = (folder / url.path.lstrip("/")).resolve()
        if path.is_dir():
            path /= "index.html"
        if url.hostname == urlsplit(ORIGIN).hostname and path.is_relative_to(site) and path.is_file():
            return route.fulfill(path=path)
        route.abort()

    page = browser.new_page(viewport={"width": 320, "height": 720})
    page.route("**/*", serve)
    errors = []
    page.on("pageerror", lambda error: errors.append(error))
    page.goto(ORIGIN + "/articles/")
    titles = page.locator("#archive-list h3:visible")
    domain = page.locator("#archive-domain")
    tag = page.locator("#archive-tag")
    count = page.get_by_role("status")
    if empty:
        expect(tag).to_be_disabled()
        expect(count).to_have_text("No published articles yet")
        expect(page.locator(".archive-invitation")).to_be_visible()
        assert not errors, errors
        page.close()
        return
    all_titles = ["estuary", "inland", "historical", "retained"]
    expect(titles).to_have_text(all_titles)
    expect(domain).to_be_visible()
    expect(tag).not_to_contain_text("Portfolio only")
    domain.select_option("Environment & Climate")
    expect(titles).to_have_text(["estuary", "inland"])
    tag.select_option("Coastal Cities")
    expect(titles).to_have_count(2)
    tag.select_option("Water")
    expect(titles).to_have_text(["estuary"])
    expect(count).to_have_text("1 of 4 articles")
    assert parse_qs(urlsplit(page.url).query) == {
        "domain": ["Environment & Climate"], "tag": ["Coastal Cities", "Water"]}
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.go_back()
    expect(titles).to_have_count(2)
    page.go_forward()
    page.reload()
    expect(titles).to_have_text(["estuary"])
    tag.select_option("C#")
    expect(titles).to_have_count(0)
    expect(page.locator("#archive-empty")).to_be_visible()
    page.get_by_role("button", name="Remove filter C#").click()
    expect(titles).to_have_text(["estuary"])
    page.locator("#archive-clear").click()
    expect(titles).to_have_text(all_titles)
    assert not urlsplit(page.url).query
    domain.select_option("Retired domain")
    expect(titles).to_have_text(["historical"])
    tag.select_option("X" * 100)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.goto(ORIGIN + "/topics/#coastal-cities")
    expect(page.locator("#coastal-cities .subject-link")).to_have_count(3)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.goto(ORIGIN + "/blogs/estuary/")
    page.locator(".article-head").get_by_role("link", name="C++", exact=True).click()
    expect(titles).to_have_text(["estuary"])
    page.goto(ORIGIN + "/articles/?tag=water&tag=COASTAL+CITIES")
    expect(titles).to_have_text(["estuary", "retained"])
    assert not errors, errors
    page.close()

    static = browser.new_page(java_script_enabled=False)
    static.route("**/*", serve)
    static.goto(ORIGIN + "/articles/")
    expect(static.locator("#archive-filters")).to_be_hidden()
    expect(static.locator("#archive-list h3:visible")).to_have_text(all_titles)
    static.locator("noscript a").click()
    expect(static.locator("#coastal-cities .subject-link")).to_have_count(3)
    static.close()


with TemporaryDirectory() as tmp, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    check(browser, Path(tmp))
    check(browser, Path(tmp) / "empty", empty=True)
    browser.close()
    print("Passed Perspectives domain, tag, history and mobile checks.")
