"""Exercise a large local Jekyll archive in Chromium. No public writes or remote traffic."""
from datetime import date, timedelta
import json
import os
from pathlib import Path
from statistics import median
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from export import ORIGIN


def build(base):
    source, site = base / "source", base / "site"
    for name in ("_data", "_includes", "_layouts", "assets"):
        shutil.copytree(name, source / name)
    shutil.copyfile("perspectives/articles.html", source / "articles.html")
    shutil.copyfile("blogs.html", source / "blogs.html")
    (source / "_authors").mkdir()
    for i in range(12):
        # A portrait must not be duplicated hundreds of times in the static archive.
        (source / f"_authors/writer-{i}.html").write_text(
            f"---\ntitle: Writer {i}\nhandle: writer-{i}\nphoto: {'AAAA' * 1000}\n---\n")
    posts = source / "_posts"
    posts.mkdir()
    for i in range(720):
        meta = dict(title=f"Field report {i:04}", description="Coastal livelihoods and regional trade.",
                    tags=["Coastal cities", f"District {i % 120}"])
        if i < 600:
            meta.update(author_handle=f"writer-{i % 12}", domain="Geography" if i % 2 else "Environment")
        if i == 599:
            meta["description"] = "A rare estuary visit."
        post_date = date(2025, 1, 1) - timedelta(days=i)
        fields = "\n".join(key + ": " + json.dumps(value) for key, value in meta.items())
        (posts / f"{post_date}-report-{i}.html").write_text(f"---\n{fields}\n---\n<p>Fieldwork.</p>")
    config = f"{Path('_config.yml').resolve()},{Path('scripts/perspectives/standalone.yml').resolve()}"
    subprocess.run(["bundle", "exec", "jekyll", "build", "--quiet", "--destination", site,
                    "--config", config], cwd=source, check=True,
                   env={**os.environ, "BUNDLE_GEMFILE": str(Path("Gemfile").resolve())})
    archive = site / "perspectives/articles/index.html"
    assert "AAAA" * 1000 not in archive.read_text()
    return site


def check(page, width):
    page.set_viewport_size({"width": width, "height": 844})
    page.goto(ORIGIN + "/articles/")
    titles = page.locator("#archive-list .story-title")
    count = page.locator("#archive-count")
    query = page.locator("#archive-query")
    expect(titles).to_have_count(20)
    expect(titles.first).to_have_text("Field report 0000")
    expect(count).to_contain_text("600 of 600")
    page.locator("#archive-domain").select_option("Geography")
    page.locator("#archive-tag").select_option("Coastal cities")
    page.locator("#archive-pages [rel=next]").press("Enter")
    expect(count).to_be_focused()
    expect(count).to_contain_text("300 of 600")
    expect(titles.first).to_have_text("Field report 0041")
    assert "page=2" in page.url and "domain=Geography" in page.url and "tag=Coastal" in page.url
    page.reload()
    expect(titles.first).to_have_text("Field report 0041")
    page.go_back()
    expect(titles.first).to_have_text("Field report 0001")
    page.go_forward()
    expect(titles.first).to_have_text("Field report 0041")
    query.fill("rare estuary")
    expect(titles).to_have_text(["Field report 0599"])
    expect(page.locator("#archive-pages")).to_be_hidden()
    assert "page=" not in page.url
    page.locator("#archive-clear").click()
    expect(titles).to_have_count(20)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # Include style/layout in the synchronous filter measurement. Report times rather
    # than using a machine-dependent timing threshold as a correctness check.
    samples = page.evaluate("""() => {
      const search = document.querySelector('#archive-query');
      const list = document.querySelector('#archive-list');
      const options = document.querySelector('#archive-tag').children[1];
      const timings = [];
      for (let i=0; i<5; i++) {
        for (const phrase of ['field','writer 3','district 99','missing','rare estuary','']) {
          const start = performance.now();
          search.value = phrase;
          search.dispatchEvent(new Event('input'));
          list.getBoundingClientRect();
          timings.push(performance.now() - start);
          if (list.querySelectorAll('.story').length > 20 || !options.isConnected)
            throw new Error('Search rebuilt an unbounded list or the tag options.');
        }
      }
      return timings;
    }""")
    print(f"{width}px, 600 articles, {len(samples)} filters with layout. Median {median(samples):.1f}ms, "
          f"p95 {sorted(samples)[-2]:.1f}ms.")
    page.goto(ORIGIN + "/articles/#month-2024-01")
    expect(page.locator("#month-2024-01")).to_be_visible()
    page.goto(ORIGIN + "/articles/?page=999")
    expect(titles.last).to_have_text("Field report 0599")
    expect(page.locator("#archive-pages [rel=next]")).to_have_attribute("aria-disabled", "true")
    page.locator("#archive-pages [rel=prev]").click()
    expect(titles.first).to_have_text("Field report 0560")
    page.goto(ORIGIN + "/blogs/")
    expect(page.locator(".blog-list .blog-card")).to_have_count(120)
    assert page.locator(".blog-list .blog-card").nth(9).evaluate("el => getComputedStyle(el).contentVisibility") == "auto"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


with TemporaryDirectory() as tmp, sync_playwright() as pw:
    site = build(Path(tmp))

    def serve(route):
        url = urlsplit(route.request.url)
        folder = site / "perspectives" if url.path.startswith("/articles/") else site
        path = (folder / url.path.lstrip("/")).resolve()
        if path.is_dir():
            path /= "index.html"
        if url.hostname == urlsplit(ORIGIN).hostname and path.is_relative_to(site) and path.is_file():
            return route.fulfill(path=path)
        route.abort()

    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(reduced_motion="reduce")
    page.route("**/*", serve)
    errors = []
    page.on("pageerror", lambda error: errors.append(error))
    for width in [320, 1366]:
        check(page, width)
    assert not errors, errors
    plain = browser.new_page(java_script_enabled=False)
    plain.route("**/*", serve)
    plain.goto(ORIGIN + "/articles/?page=2")
    expect(plain.locator("#archive-list .story:visible")).to_have_count(600)
    expect(plain.locator("#archive-pages")).to_be_hidden()
    browser.close()
