"""Run from the repository root with Bundler, Python Playwright and Chromium."""
import json
import os
from pathlib import Path
import shutil
import re
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from export import ORIGIN


def build(base, empty=False, single=False, curated=False):
    source, site = base / "source", base / "site"
    for name in ("_data", "_includes", "_layouts", "perspectives", "assets"):
        shutil.copytree(name, source / name)
    shutil.copyfile("authors.html", source / "authors.html")
    (source / "_authors").mkdir()
    (source / "_authors/writer.html").write_text('---\nlayout: author\ntitle: Test writer\nhandle: writer\nheadline: Research and writing\nbio: An introduction.\n---\n')
    if curated:
        settings = source / "_data/perspectives.yml"
        text = settings.read_text()
        text = re.sub(r'(?m)^featured_article:.*$', 'featured_article: "/blogs/historical/"', text)
        text = re.sub(r'(?m)^editor_selections:.*$', 'editor_selections: ["/blogs/estuary/", "/blogs/private/", "/blogs/estuary/"]', text)
        text = re.sub(r'(?m)^newsletter_signup_url:.*$', 'newsletter_signup_url: "https://example.com/newsletter"', text)
        settings.write_text(text)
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
    for day, (slug, domain, tags) in enumerate([] if empty else fixtures[-1:] if single else fixtures, 1):
        data = dict(layout="post", title=slug, tags=tags)
        if domain:
            data.update(domain=domain, author_handle="writer")
        elif slug == "retained":
            data.update(author_credit="Former author")
        fields = "\n".join(key + ": " + json.dumps(value) for key, value in data.items())
        date = f"2023-11-{day:02}" if slug == "historical" else f"2024-01-{day:02}"
        (posts / f"{date}-{slug}.html").write_text(f"---\n{fields}\n---\n<p>Example.</p>")
    (posts / "2024-02-01-private.html").write_text('---\nlayout: post\ntitle: PRIVATE FIXTURE\nauthor_handle: writer\nprivate: true\ndomain: Secret Domain\ntags: [Secret Tag]\n---\nHidden.\n')
    config = f"{Path('_config.yml').resolve()},{Path('scripts/perspectives/standalone.yml').resolve()}"
    subprocess.run(["bundle", "exec", "jekyll", "build", "--destination", site, "--config", config],
                   check=True, cwd=source, env={**os.environ, "BUNDLE_GEMFILE": str(Path("Gemfile").resolve())})
    return site


def check(browser, base, empty=False, single=False, curated=False):
    site = build(base, empty, single, curated)

    def serve(route):
        url = urlsplit(route.request.url)
        folder = site / "perspectives" if url.path == "/" or url.path.startswith(("/articles/", "/topics/", "/publish/", "/about/", "/feed.xml", "/reading-list/")) else site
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
        expect(page.locator("#archive-filters")).to_have_count(0)
        expect(page.locator(".archive-invitation")).to_be_visible()
        expect(page.locator(".archive-invitation")).to_contain_text("No articles have been published")
        expect(page.locator('.archive-invitation a[href*="topic=pitch"]')).to_be_visible()
        expect(page.locator('.reader-follow input[type="email"]')).to_be_disabled()
        expect(page.locator('.reader-follow button')).to_be_disabled()
        page.goto(ORIGIN + "/topics/")
        expect(page.locator('.domain-entry h3 a')).to_have_count(0)
        expect(page.locator('.domain-entry a[href*="topic=pitch"]').first).to_be_visible()
        expect(page.locator('.pub-subjects a[href$="#browse-tags"]')).to_have_count(0)
        expect(page.locator('.pub-subjects a').nth(1)).to_have_attribute('href', re.compile(r'/topics/#domain-'))
        page.goto(ORIGIN + "/authors/")
        expect(page.locator('[data-directory-filters]')).to_have_count(0)
        expect(page.locator('[data-author-card]')).to_have_count(1)
        assert not errors, errors
        page.close()
        return
    if single:
        expect(titles).to_have_text(["estuary"])
        expect(page.locator('#archive-filters')).to_be_hidden()
        page.goto(ORIGIN + "/articles/?q=missing")
        expect(page.locator('#archive-filters')).to_be_visible()
        expect(page.locator('#archive-empty')).to_be_visible()
        page.locator('#archive-clear').click()
        expect(titles).to_have_text(["estuary"])
        assert not errors, errors
        page.close()
        return
    all_titles = ["estuary", "inland", "retained", "historical"]
    expect(titles).to_have_text(all_titles)
    expect(domain).to_be_visible()
    expect(page.locator('#archive-list')).not_to_contain_text('PRIVATE FIXTURE')
    expect(page.locator('.pub-subjects a', has_text='Environment & Climate')).to_have_attribute('href', re.compile(r'/articles/\?domain='))
    expect(page.locator('.pub-subjects a[href$="#browse-tags"]')).to_have_count(1)
    expect(page.locator('[data-archive-month]:visible')).to_have_count(2)
    query = page.locator('#archive-query')
    query.fill('historical')
    expect(titles).to_have_text(['historical'])
    expect(page.locator('[data-archive-month]:visible')).to_have_count(1)
    page.reload()
    expect(query).to_have_value('historical')
    expect(titles).to_have_text(['historical'])
    query.fill('Former author')
    expect(titles).to_have_text(['retained'])
    query.fill('')
    expect(titles).to_have_text(all_titles)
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
    if curated:
        page.goto(ORIGIN + "/")
        expect(page.locator('.lead h1')).to_have_text('historical')
        expect(page.get_by_role('heading', name='Editor’s selections')).to_be_visible()
        expect(page.locator('.story-title')).to_have_text(['estuary', 'inland', 'retained'])
        expect(page.locator('main')).not_to_contain_text('PRIVATE FIXTURE')
        expect(page.locator('.reader-follow input')).to_have_count(0)
        expect(page.get_by_role('link', name='Sign up for email updates')).to_have_attribute('href', 'https://example.com/newsletter')
    page.goto(ORIGIN + "/publish/")
    expect(page.locator('.publication-brief')).to_contain_text('800–1,500')
    expect(page.locator('.publication-brief')).to_contain_text('14 days')
    expect(page.locator('.publication-brief')).to_contain_text('no fee to submit, publish or read')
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
    check(browser, Path(tmp) / "single", single=True)
    check(browser, Path(tmp) / "curated", curated=True)
    browser.close()
    print("Passed Perspectives search, domains, tags, history, monthly groups, empty/sparse states, author acquisition, curated features and newsletter checks.")
