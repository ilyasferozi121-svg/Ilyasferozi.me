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
    portrait = Path("source-assets/portrait/mohammad-ilyas-profile-96.webp")
    (source / portrait).parent.mkdir(parents=True)
    shutil.copyfile(portrait,source / portrait)
    for name in ["about.html", "education.html", "draft-library.html", "recover.html", "contribute.html", "write.html", "index.html", "blogs.html", "authors.html", "profile.html", "admin.html", "sitemap.xml"]:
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
    # Jekyll skips null values when merging configuration overlays.
    local.write_text(re.sub(r"(?m)^perspectives_url:.*$", "", Path("_config.yml").read_text()))
    build(str(local), fallback)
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
    for site, prefix in [(fallback, "perspectives"), (publication, "")]:
        for route in [prefix, prefix + "/articles", "authors/writer", "blogs/guest-essay"]:
            html = page(site, route.strip("/"))
            header = html.split('<header class="pub-header">', 1)[1].split('</header>', 1)[0]
            assert header.count('class="account-enter" href="/profile/">Sign in</a>') == 1
            assert 'id="pub-nav"' in header and 'perspectives/masthead.css' in html
            assert '/topics/#diplomacy"' in header and header.count('aria-current="page"') == 1
            assert 'class="account-toggle"' in header and 'public-account.js' in html
    exported = publication / "source-assets/blog/2024/01"
    assert {file.stem for file in exported.iterdir()} == {"cover", "body", "body-480w"}
    for route in ["profile", "admin", "write", "contribute"]:
        shell = page(publication, route)
        assert "data-perspectives-desk" in shell and "desk-firebase-config" in shell
        assert 'content="noindex,follow"' in shell and "googletagmanager" not in shell
        assert 'href="/profile/"' in shell
        assert 'http-equiv="refresh"' not in shell
        for build_dir, prefix in [(fallback, "/perspectives"), (publication, "")]:
            desk = page(build_dir, route)
            assert '<meta name="referrer" content="strict-origin">' in desk
            assert desk.count("data-google-login") == int(route == "profile")
            assert f'class="pub-brand" href="{prefix}/"' in desk and "perspectives/desk.css" in desk
            assert 'id="pub-nav"' in desk and 'perspectives/masthead.css' in desk
            assert 'perspectives/journal.js' in desk and 'js/navigation.js' not in desk
            for target in ("articles", "topics", "about", "publish"):
                assert f'href="{prefix}/{target}/"' in desk
            assert 'href="/authors/"' in desk
    assert (publication / 'assets/js/desk-routes.js').is_file()
    for route in ["recover", "assets/js/recovery.js", "blogs/owner-last", "assets/js/contributor-github.js"]:
        assert not (publication / route).exists()
    writing = page(publication, "write")
    guest_index = writing.split('id="guest-writing-index">', 1)[1].split('</template>', 1)[0]
    assert '_posts/2024-01-05-guest-markdown.md' in guest_index and 'owner-first' not in guest_index
    assert f'value="{ORIGIN}/topics/"' in writing and f'value="{PORTFOLIO}/blogs/owner-first/"' in writing
    assert "Field researcher" in page(publication, "authors/writer")
    assert 'href=""' not in page(publication, "authors/writer")
    assert "Title guest-markdown" in page(publication, "authors/writer")
    assert "Full text of guest-markdown" in page(publication, "blogs/guest-markdown")
    assert "Full text of guest-essay" in page(publication, "blogs/guest-essay")
    assert 'href="https://ilyasferozi.me/research/"' in page(publication, "blogs/guest-essay")
    assert 'href="/contribute/#profile"' in page(publication, "publish")
    assert "Sign in to Perspectives with Google" in page(publication, "publish")
    assert "retain all rights to your original writing" in page(publication, "publish")
    assert 'href="/contribute/#new"' in page(publication, "publish")
    for path in publication.rglob("index.html"):
        html = path.read_text()
        assert not re.search(r"write for (us|perspectives)", html, re.I), path
        assert "/write-for-us/" not in html, path
        if path.parent.name != "write-for-us":
            assert "Publish your work" in html, path
    legacy = page(publication, "write-for-us")
    assert f'content="0; url={ORIGIN}/publish/"' in legacy and "noindex" in legacy
    assert 'content="0; url=/perspectives/publish/"' in page(fallback, "perspectives/write-for-us")
    topics = page(publication, "topics")
    assert topics.count('id="diplomacy"') == 1 and 'id="coastal-cities"' in topics
    assert topics.count("Title guest-essay") == 2
    article = page(publication, "blogs/guest-essay")
    schema = json.loads(re.search('<script type="application/ld\\+json">(.*?)</script>', article, re.S)[1])
    assert schema["url"] == ORIGIN + "/blogs/guest-essay/"
    assert schema["author"]["name"] == "Test Writer"
    assert schema["author"]["url"] == ORIGIN + "/authors/writer/"
    assert schema["publisher"]["url"] == ORIGIN + "/"
    assert schema["copyrightHolder"]["@id"] == schema["author"]["@id"]
    assert "© 2024 Test Writer" in article
    assert "© 2024 Former Author" in page(publication, "blogs/retained")
    assert 'Title owner' not in article
    assert urls(publication) == {ORIGIN + route for route in [
        "/", "/articles/", "/topics/", "/about/", "/publish/", "/authors/", "/authors/writer/",
        "/blogs/guest-essay/", "/blogs/guest-markdown/", "/blogs/retained/"]}

    cutover = base / "cutover.yml"
    cutover.write_text("perspectives_url: " + ORIGIN)
    build("_config.yml," + str(cutover), live)
    assert PORTFOLIO + "/blogs/owner-last/" in urls(live)
    assert f'content="0; url={ORIGIN}/publish/"' in page(live, "perspectives/write-for-us")
    assert f'content="0; url={ORIGIN}/publish/"' in page(live, "perspectives/publish")
    assert f'href="{ORIGIN}/"' in page(live, "")
    assert f'href="{ORIGIN}/blogs/guest-essay/"' in page(publication, "profile")
    assert f'href="{PORTFOLIO}/blogs/owner-last/"' in page(publication, "admin")
    for build_dir, journal in [(fallback, "/perspectives"), (live, ORIGIN)]:
        for route in ["", "about", "education", "blogs", "blogs/owner-last"]:
            html = page(build_dir, route)
            assert f'href="{journal}/"' in html
            for marker in ("account-nav", "data-account-pending", "desk-firebase-config", "public-account.js",
                           "account.css", 'href="/profile/', 'href="/contribute/', 'href="/admin/', 'href="/write/'):
                assert marker not in html, (route, marker)
    assert f'content="0; url={ORIGIN}/profile/#drafts"' in page(live, "recover")
    for build_dir in (live, publication):
        for path in ["profile", "admin", "write", "contribute", "recover"]:
            if path == "recover" and build_dir == publication:
                continue
            shell = page(build_dir, path)
            assert 'type="password"' not in shell and 'old-token' not in shell
            assert "GitHub token" not in shell and "GitHub draft" not in shell
        for module in ("contributor-github", "contributor-setup", "author-directory", "author-management", "recovery"):
            assert not (build_dir / "assets/js" / (module + ".js")).exists()
        auth = (build_dir / "assets/js/contributor-firebase.js").read_text()
        assert "GoogleAuthProvider" in auth and "signInProvider !== 'google.com'" in auth
        assert "GithubAuthProvider" not in auth and "contributor-github" not in auth
    assert "github" not in page(publication, "profile").lower()
    assert "api.github.com" not in page(publication, "contribute")
    for route in ("admin", "write"):
        assert "https://api.github.com" in page(publication, route)
    archive = page(live, "recover/library")
    assert 'draft-library.js' in archive and 'account-nav' not in archive and 'desk-redirect.js' not in archive
    assert '<meta name="referrer" content="strict-origin">' in archive
    assert '<meta name="referrer" content="no-referrer">' in page(live, "recover")
    assert 'desk-firebase-config' not in page(live, "recover")
    for route in ["profile", "admin", "write", "contribute"]:
        redirect = page(live,route)
        assert '<meta name="referrer" content="no-referrer">' in redirect
        assert f'href="{ORIGIN}/{route}/"' in redirect and 'desk-redirect.js' in redirect
        assert 'desk-firebase-config' not in redirect
    assert not any("guest-" in url or "retained" in url or "/authors/" in url or "/perspectives/" in url
                   for url in urls(live))
    for route in ["perspectives/", "perspectives/topics/", "blogs/guest-essay/", "authors/writer/"]:
        html = page(live, route)
        assert 'content="0; url=' + ORIGIN + "/" + route.removeprefix("perspectives/") + '"' in html
    print("Passed portfolio, Perspectives, author attribution, metadata, sitemap and cutover tests.")
