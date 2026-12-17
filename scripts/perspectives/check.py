"""Run from the portfolio root with Python 3.10+ and the project's Ruby bundle."""
from pathlib import Path
import json
import os
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from xml.etree import ElementTree

from export import export, ORIGIN, PORTFOLIO


def build(config, output):
    configs = ",".join(str(Path(name).resolve()) for name in config.split(","))
    subprocess.run(["bundle", "exec", "jekyll", "build", "--config", configs,
                    "--destination", str(output)], check=True, cwd=source,
                   env={**os.environ, "BUNDLE_GEMFILE": str(Path("Gemfile").resolve())})


def urls(directory):
    tree = ElementTree.parse(directory / "sitemap.xml")
    return {loc.text for loc in tree.findall(".//{*}loc")}


def page(directory, route):
    return (directory / route / "index.html").read_text()


with TemporaryDirectory() as tmp:
    base = Path(tmp)
    source = base / "src"
    source.mkdir()
    for name in ["_data", "_includes", "_layouts", "perspectives", "assets"]:
        shutil.copytree(name, source / name)
    for name in ["index.html", "blogs.html", "authors.html", "profile.html", "admin.html", "sitemap.xml"]:
        shutil.copyfile(name, source / name)
    (source / "_authors").mkdir()
    (source / "_authors/writer.html").write_text("""---
layout: author
title: Test Writer
handle: writer
bio: Field researcher
---
""")
    (source / "_posts").mkdir()
    media = source / "source-assets/blog/2024/01"
    media.mkdir(parents=True)
    for image in ("cover", "body", "body-480w", "unused"):
        (media / (image + ".webp")).write_bytes(b"image fixture")
    samples = [
        ("owner-first", ""), ("owner-mid", ""), ("owner-last", ""),
        ("retained", "author_credit: Former Author"),
        ("guest-markdown", "author_handle: writer\ncover_image: /source-assets/blog/2024/01/cover.webp"),
        ("guest-essay", "author_handle: writer"),
    ]
    for i, (slug, author) in enumerate(samples):
        ext = "html" if slug in ("retained", "guest-essay") else "md"
        path = source / f"_posts/2024-01-0{i+1}-{slug}.{ext}"
        picture = ('<img src="/source-assets/blog/2024/01/body.webp" '
                   'srcset="/source-assets/blog/2024/01/body-480w.webp 480w" alt="Example">')
        path.write_text(f"""---
layout: post
title: Title {slug}
tags: [diplomacy, Coastal Cities]
description: A sample for the test
{author}
---
<p>Full text of {slug}. <a href="/research/">Research</a></p>
{picture if slug == "guest-markdown" else ""}
""")
    fallback, raw, live, publication = [base / name for name in ("fallback", "raw", "live", "export")]
    # Always exercise the pre-launch layout, even after the live domain is enabled.
    local = base / "fallback.yml"
    local.write_text("perspectives_url: null")
    build("_config.yml," + str(local), fallback)
    home = page(fallback, "")
    library = page(fallback, "blogs")
    assert "Title owner-last" in home and "Title owner-mid" in home and "Title owner-first" not in home
    assert "Title owner-first" in library
    for slug, author in samples:
        if author:
            assert slug not in home + library + page(fallback, "blogs/owner-mid")
            assert slug in page(fallback, "perspectives/articles")
        else:
            assert slug not in page(fallback, "perspectives/articles")
    assert "Title guest-essay" in page(fallback, "perspectives")
    assert "Title guest-markdown" in page(fallback, "perspectives")
    assert "Former Author" in page(fallback, "blogs/retained")
    assert "Test Writer" in page(fallback, "blogs/guest-essay")
    assert "Title retained" not in page(fallback, "authors/writer")
    assert page(fallback, "admin").count('data-section="guest-articles"') == 3
    assert PORTFOLIO + "/blogs/guest-essay/" in urls(fallback)
    assert 'href="/perspectives/"' in home
    assert 'href="/authors/"' in page(fallback, "perspectives")

    build("_config.yml,scripts/perspectives/standalone.yml", raw)
    export(raw, publication)
    exported = publication / "source-assets/blog/2024/01"
    assert {file.stem for file in exported.iterdir()} == {"cover", "body", "body-480w"}
    for route in ["profile", "admin", "write", "contribute", "blogs/owner-last", "assets/desk.rules"]:
        assert not (publication / route).exists()
    assert "Field researcher" in page(publication, "authors/writer")
    assert 'href=""' not in page(publication, "authors/writer")
    assert "Title guest-markdown" in page(publication, "authors/writer")
    assert "Full text of guest-markdown" in page(publication, "blogs/guest-markdown")
    assert "Full text of guest-essay" in page(publication, "blogs/guest-essay")
    assert 'href="https://ilyasferozi.me/research/"' in page(publication, "blogs/guest-essay")
    assert 'href="https://ilyasferozi.me/contribute/#profile"' in page(publication, "write-for-us")
    topics = page(publication, "topics")
    assert topics.count('id="diplomacy"') == 1 and 'id="coastal-cities"' in topics
    assert topics.count("Title guest-essay") == 2
    article = page(publication, "blogs/guest-essay")
    schema = json.loads(re.search('<script type="application/ld\\+json">(.*?)</script>', article, re.S)[1])
    assert schema["url"] == ORIGIN + "/blogs/guest-essay/"
    assert schema["author"]["name"] == "Test Writer"
    assert schema["author"]["url"] == ORIGIN + "/authors/writer/"
    assert schema["publisher"]["url"] == ORIGIN + "/"
    assert 'Title owner' not in article
    assert urls(publication) == {ORIGIN + route for route in [
        "/", "/articles/", "/topics/", "/about/", "/write-for-us/", "/authors/", "/authors/writer/",
        "/blogs/guest-essay/", "/blogs/guest-markdown/", "/blogs/retained/"]}

    cutover = base / "cutover.yml"
    cutover.write_text("perspectives_url: " + ORIGIN)
    build("_config.yml," + str(cutover), live)
    assert PORTFOLIO + "/blogs/owner-last/" in urls(live)
    assert f'href="{ORIGIN}/"' in page(live, "")
    assert f'href="{ORIGIN}/blogs/guest-essay/"' in page(live, "profile")
    assert not any("guest-" in url or "retained" in url or "/authors/" in url or "/perspectives/" in url
                   for url in urls(live))
    for route in ["perspectives/", "perspectives/topics/", "blogs/guest-essay/", "authors/writer/"]:
        html = page(live, route)
        assert 'content="0; url=' + ORIGIN + "/" + route.removeprefix("perspectives/") + '"' in html
    print("Passed portfolio, Perspectives, author attribution, metadata, sitemap and cutover tests.")
