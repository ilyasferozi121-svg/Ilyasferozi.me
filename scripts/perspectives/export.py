"""Export public Perspectives pages and the client-side writing desk from the standalone Jekyll build."""
from html.parser import HTMLParser
from pathlib import Path
import json
import re
import shutil
import sys
from xml.etree import ElementTree as ET

ORIGIN = "https://perspectives.ilyasferozi.me"
PORTFOLIO = "https://ilyasferozi.me"


# Static sign-in shells are public. Private data is fetched through Firebase
# after authentication and is never embedded in these files or the sitemap.
DESKS = ("profile", "contribute", "write", "admin")
CSS = ("theme", "article", "account", "account-profile", "administration", "contributors",
       "editor", "base", "writing-room", "writing-steps", "author-profile-editor")
JS = ("theme", "article", "article-topics", "account-data", "account-model", "account-profile", "account-session", "administration",
      "contributor-data", "contributor-firebase", "contributor-photo", "contributors",
      "desk-access", "desk-routes", "draft-cloud", "editor", "editor-content", "editor-media",
      "interactions", "library-index", "navigation", "public-account", "writing-details", "writing-library", "writing-room", "writing-controls", "writing-tools", "writing-steps")
JS += ("reading-sync", "article-media", "author-profile-data", "author-profile-editor", "settings-navigation", "account-gestures")


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.publication = self.noindex = self.desk = False
        self.images = set()
        self.canonical = None
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "img":
            sources = [values.get("src", ""), *values.get("srcset", "").split(",")]
            for item in sources:
                image = item.strip().partition(" ")[0].removeprefix(ORIGIN).removeprefix("/")
                if re.fullmatch(r"source-assets/blog/[\w/-]+\.(?:jpg|jpeg|webp|png|gif)", image):
                    self.images.add(image)
        if tag == "html":
            self.desk = "data-perspectives-desk" in values
            self.publication = values.get("data-publication") == "perspectives"
        if tag == "link" and values.get("rel") == "canonical":
            self.canonical = values.get("href")
        if tag == "meta" and values.get("name") == "robots":
            self.noindex = "noindex" in values.get("content", "")


def export(root, dest):
    # Require a fresh output folder. A reused folder could retain removed articles.
    dest.mkdir(parents=True)
    sitemap = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
    pages = {}
    images = set()
    for folder in ("perspectives", "authors", "blogs"):
        for path in sorted((root / folder).rglob("index.html")):
            html = path.read_text()
            page = Page(html)
            if not page.publication:
                continue
            base = root / folder if folder == "perspectives" else root
            url = "/" + path.relative_to(base).as_posix().removesuffix("index.html")
            if url in pages or page.canonical != ORIGIN + url:
                raise ValueError(f"Unexpected canonical or duplicate page for {url}")
            pages[url] = html
            if not page.noindex:
                ET.SubElement(ET.SubElement(sitemap, "url"), "loc").text = page.canonical
            images.update(page.images)
    for url in ["/", "/authors/", "/articles/", "/topics/", "/about/", "/publish/"]:
        if url not in pages:
            raise ValueError("Missing publication page " + url)

    def article_link(match):
        # Keep portfolio links inserted by the shared Markdown editor working.
        path = match[1]
        if path.startswith("/perspectives/"):
            return 'href="' + path.removeprefix("/perspectives")
        if path.startswith(("/blogs/", "/authors/")) and path in pages:
            return match[0]
        return 'href="' + PORTFOLIO + path

    for url, html in pages.items():
        if url.startswith("/blogs/"):
            before, sep, body = html.partition('id="article-content"')
            content, end, after = body.partition("</article>")
            html = before + sep + re.sub(r'href="(/(?!/)[^"?#]*)', article_link, content) + end + after
        directory = dest / url.lstrip("/")
        directory.mkdir(parents=True, exist_ok=True)
        (directory / "index.html").write_text(html)
    # Preserve bookmarks without adding the old address to the sitemap.
    legacy = root / "perspectives/write-for-us/index.html"
    redirect = Page(legacy.read_text())
    if not redirect.noindex or redirect.canonical != ORIGIN + "/publish/":
        raise ValueError("Invalid author guidelines redirect")
    (dest / "write-for-us").mkdir()
    shutil.copyfile(legacy, dest / "write-for-us/index.html")

    for name in DESKS:
        path = Path(name) / "index.html"
        html = (root / path).read_text()
        page = Page(html)
        if not page.desk or not page.noindex or page.canonical != f"{ORIGIN}/{name}/":
            raise ValueError(f"Invalid desk route {name}")
        (dest / name).mkdir()
        (dest / path).write_text(html)

    feed = root / "perspectives/feed.xml"
    channel = ET.parse(feed).find("channel")
    if channel is None or channel.findtext("link") != ORIGIN + "/":
        raise ValueError("Expected the standalone publication feed")
    for item in channel.findall("item"):
        link = item.findtext("link", "")
        if not link.startswith(ORIGIN + "/blogs/") or link.removeprefix(ORIGIN) not in pages:
            raise ValueError(f"Unexpected article in feed: {link}")
    shutil.copyfile(feed, dest / "feed.xml")

    catalogue = root / "perspectives/search.json"
    records = json.loads(catalogue.read_text())
    for group, prefix in [("articles", "/blogs/"), ("authors", "/authors/")]:
        for item in records[group]:
            if not item["url"].startswith(prefix) or item["url"] not in pages:
                raise ValueError("Unpublished page in search catalogue")
    shutil.copyfile(catalogue, dest / "search.json")

    files = [f"assets/css/{name}.css" for name in CSS]
    files.extend(f"assets/js/{name}.js" for name in JS)
    files.extend(["assets/profile-hills.svg", "assets/desk.rules", "assets/protect-main.json",
                  "source-assets/portrait/mohammad-ilyas-profile-96.webp"])
    for asset in [*files, *sorted(images)]:
        (dest / asset).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / asset, dest / asset)
    shutil.copytree(root / "assets/js/writing", dest / "assets/js/writing")
    shutil.copytree(root / "assets/perspectives", dest / "assets/perspectives")
    ET.ElementTree(sitemap).write(dest / "sitemap.xml", encoding="utf-8", xml_declaration=True)
    (dest / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {ORIGIN}/sitemap.xml\n")
    print(f"Exported {len(pages)} public pages and {len(DESKS)} desk routes")


if __name__ == "__main__":
    export(Path(sys.argv[1]), Path(sys.argv[2]))
