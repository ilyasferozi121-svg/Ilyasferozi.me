"""Check a populated standalone fixture. Run with the site directory as argument."""
from pathlib import Path
import shutil
import sys
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

from export import ORIGIN, PORTFOLIO


def check(browser, site):
    site = Path(site).resolve()
    article = next((path for path in sorted((site / "blogs").glob("*/index.html"))
                    if "data-reader-article" in (html := path.read_text()) and "noindex" not in html), None)
    assert article, "Supply a populated standalone fixture with at least one public article"
    route = "/" + article.parent.relative_to(site).as_posix() + "/"
    canonical = ORIGIN + route
    # Use a preview host and a query to catch accidental sharing of the address bar.
    preview = "https://preview.example.org" + route + "?preview=local#test"

    def serve(request):
        url = urlsplit(request.request.url)
        path = (site / url.path.lstrip("/")).resolve()
        if path.is_dir():
            path /= "index.html"
        if url.hostname == "preview.example.org" and path.is_relative_to(site) and path.is_file():
            return request.fulfill(path=path)
        request.abort()

    page = browser.new_page(viewport={"width": 320, "height": 720})
    page.route("**/*", serve)
    page.goto(preview)
    article_tools = page.locator("[data-reader-article]")
    expect(article_tools).to_be_visible()
    title = page.locator(".article-head h1").text_content()
    author = article_tools.get_attribute("data-reader-name")
    date = article_tools.get_attribute("data-reader-date")[:10].replace("-", "/")
    for key, value in {"title": title, "author": author, "publication_date": date,
                       "fulltext_html_url": canonical, "journal_title": "Perspectives"}.items():
        expect(page.locator(f'meta[name="citation_{key}"]')).to_have_attribute("content", value)
    citation = page.locator("[data-reader-citation]")
    citation_text = citation.text_content()
    assert author in citation_text and title in citation_text and canonical in citation_text
    page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:t=>window.copied=t}})")
    article_tools.get_by_role("button", name="Copy citation").click()
    assert page.evaluate("window.copied") == citation_text
    href = page.get_by_role("link", name="Suggest a correction").get_attribute("href")
    assert href.startswith(PORTFOLIO + "/contact/?")
    assert parse_qs(urlsplit(href).query) == {"topic": ["privacy"], "article": [canonical]}
    for label, extension, fields in (
        ("RIS", ".ris", ["TY  - JOUR", "TI  - " + title, "AU  - " + author, "DA  - " + date, "UR  - " + canonical]),
        ("BibTeX", ".bib", ["@article{", "journal = {Perspectives}", "year = {" + date[:4] + "}", "url = {" + canonical + "}"]),
    ):
        with page.expect_download() as pending:
            page.get_by_role("link", name="Download " + label).click()
        download = pending.value
        assert download.suggested_filename.endswith(extension)
        contents = download.path().read_text()
        assert all(field in contents for field in fields) and "preview.example.org" not in contents
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.evaluate("window.print=()=>window.printed=true")
    page.get_by_role("button", name="Print article").click()
    assert page.evaluate("window.printed")
    page.emulate_media(media="print")
    expect(citation).to_be_visible()
    for selector in ("[data-reader-exports]", ".article-related", ".article-links", ".reader-author-cta", "body > footer"):
        expect(page.locator(selector)).to_be_hidden()
    page.close()

    static = browser.new_page(java_script_enabled=False)
    static.route("**/*", serve)
    static.goto(preview)
    expect(static.locator("[data-reader-citation]")).to_be_visible()
    expect(static.locator("[data-reader-citation]")).to_have_text(citation_text)
    expect(static.locator("[data-reader-exports]")).to_be_hidden()
    static.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
        check(browser, sys.argv[1])
        browser.close()
        print("Passed Perspectives citation, downloads, mobile, print and correction checks.")
