"""Run from the portfolio root with Python 3.10+ and the project's Ruby bundle."""
from html import escape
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


def check_search_metadata(directory, slug, origin, suffix, title, description):
    html = page(directory, "blogs/" + slug)
    assert f"<title>{escape(title)}{suffix}</title>" in html
    assert f'<link rel="canonical" href="{origin}/blogs/{slug}/">' in html
    assert f'<meta name="description" content="{escape(description)}">' in html
    for field, value in [("title", title), ("description", description)]:
        assert f'<meta property="og:{field}" content="{escape(value)}">' in html
        assert f'<meta name="twitter:{field}" content="{escape(value)}">' in html
    # Search copy must not replace the headline and introduction readers see.
    assert f"<h1>Title {slug}</h1>" in html and ">A sample for the test</p>" in html
    schema = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)[1])
    assert schema["headline"] == f"Title {slug}" and schema["description"] == description


with TemporaryDirectory() as tmp:
    base = Path(tmp)
    source = base / "src"
    source.mkdir()
    for name in ["_data", "_includes", "_layouts", "perspectives", "assets"]:
        shutil.copytree(name, source / name)
    domains = ["History", "Environment & Climate"]
    (source / "_data/domains.json").write_text(json.dumps(domains))
    portrait = Path("source-assets/portrait/mohammad-ilyas-profile-96.webp")
    (source / portrait).parent.mkdir(parents=True)
    shutil.copyfile(portrait,source / portrait)
    for name in ["about.html", "education.html", "draft-library.html", "recover.html", "contribute.html", "write.html", "index.html", "blogs.html", "authors.html", "profile.html", "admin.html", "sitemap.xml", "feed.xml"]:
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
    (source / "_posts/2024-01-07-private.html").write_text("""---
layout: post
published: false
author_handle: writer
title: Private essay
domain: Private Work
tags: [Unpublished]
---
""")
    # The writing desk is a public shell. Only public labels may appear in its index.
    for day, field in enumerate(("private: true", "noindex: true", "hidden: true", "unlisted: true",
                                 "visibility: private", "status: draft", "listed: false"), 1):
        (source / f"_posts/2023-01-{day:02}-restricted-{day}.md").write_text(
            f"---\nlayout: post\ntitle: Excluded {day}\n{field}\n---\n")
    special_title = 'Trade & "policy" </script><script>unsafe()</script>'
    (source / "_posts/2023-02-10-special.markdown").write_text(
        f"---\nlayout: post\ntitle: {json.dumps(special_title)}\npermalink: /blogs/custom/\n---\n")
    media = source / "source-assets/blog/2024/01"
    media.mkdir(parents=True)
    for image in ("cover", "cover-480w", "body", "body-480w", "unused"):
        (media / (image + ".webp")).write_bytes(b"image fixture")
    personal = "domain: Personal Work\ntags: [Portfolio Only]"
    cover = ("\ncover_image: /source-assets/blog/2024/01/cover.webp"
             "\ncover_srcset: /source-assets/blog/2024/01/cover-480w.webp 480w")
    samples = [
        ("owner-first", "", personal), ("owner-mid", "", personal), ("owner-last", "", personal),
        ("retained", "author_credit: Former Author", "tags: [diplomacy]"),
        ("guest-markdown", "author_handle: writer" + cover,
         "domain: Regional Studies\ntags: [Coastal Cities, Research & Policy]"),
        ("guest-essay", "author_handle: writer" + cover, "domain: Environment & Climate\ntags: [Diplomacy, Coastal Cities]"),
    ]
    seo_title = 'Trade & "policy" </title><script>unsafe()</script>'
    seo_description = 'On "trade" & policy </script><script>unsafe()</script>'
    for i, (slug, author, subjects) in enumerate(samples):
        ext = "html" if slug in ("retained", "guest-essay") else "md"
        path = source / f"_posts/2024-01-0{i+1}-{slug}.{ext}"
        picture = ('<img src="/source-assets/blog/2024/01/body.webp" '
                   'srcset="/source-assets/blog/2024/01/body-480w.webp 480w" alt="Example">')
        if slug in ("owner-first", "guest-markdown"):
            subjects += f"\nseo_title: {json.dumps(seo_title)}\nseo_description: {json.dumps(seo_description)}"
        elif slug in ("owner-last", "guest-essay"):
            subjects += '\nseo_title: "  "\nseo_description: "  "'
        path.write_text(f"""---
layout: post
title: Title {slug}
{subjects}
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
    for html in (home, library, page(fallback, "blogs/owner-mid")):
        assert "data-post-thumbnail" in html and "post-thumbnails.css" in html and "post-thumbnails.js" in html
    for bundle, sources in {"base": ["site", "interactions"],
                            "home": ["home-sections", "profile", "dot-rail"]}.items():
        assert f"/assets/css/{bundle}.css" in home
        contents = (fallback / f"assets/css/{bundle}.css").read_text()
        for part in sources:
            assert (source / f"assets/css/{part}.css").read_text().strip() in contents
    assert "My Writing · Personal Work" in page(fallback, "blogs/owner-first")
    for slug, author, _ in samples:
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
            assert '/topics/#browse-tags"' in header and header.count('aria-current="page"') == 1
            assert '/articles/?domain=Environment+%26+Climate"' in header
            assert 'class="account-toggle"' in header and 'public-account.js' in html
        index = (site / prefix / "search.json").read_text()
        assert "Private Work" not in index and "Personal Work" not in index and "Title owner" not in index
        assert {item["url"] for item in json.loads(index)["articles"]} == {
            "/blogs/guest-essay/", "/blogs/guest-markdown/", "/blogs/retained/"}
        archive = page(site, (prefix + "/articles").strip("/"))
        srcset = 'srcset="/source-assets/blog/2024/01/cover-480w.webp 480w"'
        assert srcset + ' sizes="(max-width: 740px) 90vw, 200px"' in archive
        assert srcset + ' sizes="(max-width: 740px) 90vw, (max-width: 1348px) 45.24vw, 610px"' in page(site, prefix)
        topics = page(site, (prefix + "/topics").strip("/"))
        base_url = "/perspectives" if prefix else ORIGIN
        assert (site / "assets/perspectives/archive.js").is_file()
        assert "perspectives/archive.js" in archive and "<noscript>" in archive
        assert archive.count('<article class="story">') == 3 and "Former Author" in archive
        assert archive.count('class="story-domain"') == 2
        assert re.findall(r'<option value="([^"]+)">', archive) == [
            "History", "Environment &amp; Climate", "Regional Studies",
            "Coastal Cities", "Diplomacy", "Research &amp; Policy"]
        assert 'id="pakistan"' in topics and 'id="coastal-cities"' in topics
        assert topics.count('id="diplomacy"') == 1
        assert topics.count("Title guest-essay") == 3 and topics.count("Title retained") == 1
        assert f'href="{base_url}/articles/?domain=Regional+Studies"' in topics
        assert f'href="{base_url}/articles/?tag=Research+%26+Policy"' in topics
        for html in [page(site, prefix), archive, topics, page(site, "blogs/guest-essay"), page(site, "authors/writer")]:
            assert "Personal Work" not in html and "Portfolio Only" not in html
            assert "Private Work" not in html and "Unpublished" not in html
            assert f'href="{base_url}/articles/?tag=Coastal+Cities"' in html
    exported = publication / "source-assets/blog/2024/01"
    assert {file.stem for file in exported.iterdir()} == {"cover", "cover-480w", "body", "body-480w"}
    for route in ["profile", "admin", "write", "contribute"]:
        shell = page(publication, route)
        assert "data-perspectives-desk" in shell and "desk-firebase-config" in shell
        assert 'content="noindex,follow"' in shell and "googletagmanager" not in shell
        assert 'href="/profile/"' in shell
        assert 'http-equiv="refresh"' not in shell
        for build_dir, prefix in [(fallback, "/perspectives"), (publication, "")]:
            desk = page(build_dir, route)
            if route == "write":
                journal = ORIGIN if build_dir == publication else PORTFOLIO
                index = re.search(r'<script [^>]*id="library-index"([^>]*)>(.*?)</script>', desk, re.S)
                assert index and f'data-portfolio="{PORTFOLIO}"' in index[1] and f'data-journal="{journal}"' in index[1]
                assert "<" not in index[2]
                expected = [dict(path="_posts/2023-02-10-special.markdown", title=special_title,
                                 date="2023-02-10", url=PORTFOLIO + "/blogs/custom/", publication="My Writing")]
                for day, (slug, author, _) in enumerate(samples, 1):
                    ext = "html" if slug in ("retained", "guest-essay") else "md"
                    date = f"2024-01-{day:02}"
                    expected.append(dict(path=f"_posts/{date}-{slug}.{ext}", title=f"Title {slug}", date=date,
                                         url=(journal if author else PORTFOLIO) + f"/blogs/{slug}/",
                                         publication="Perspectives" if author else "My Writing"))
                assert json.loads(index[2]) == expected[::-1]
                select = re.search(r'<select\b[^>]*id="post-domain"[^>]*>(.*?)</select>', desk, re.S)
                assert select and 'name="domain"' in select[0] and select.end() < desk.index('id="post-tags"')
                options = re.findall(r'<option[^>]*value="([^"]*)"[^>]*>\s*([^<]*?)\s*</option>', select[1])
                assert options == [("", "Choose a domain")] + [(escape(d), escape(d)) for d in domains]
            if route in ("contribute", "admin"):
                taxonomy = json.loads(desk.split('id="article-taxonomy">', 1)[1].split('</script>', 1)[0])
                assert taxonomy["domains"] == domains
                assert {"Coastal Cities", "Research & Policy", "Diplomacy", "Pakistan",
                        "Balochistan", "China", "South Asia", "Water Security", "Geopolitics",
                        "Environmental Security"} <= set(taxonomy["tags"])
                assert "Portfolio Only" not in taxonomy["tags"] and "Unpublished" not in taxonomy["tags"]
                assert sum(tag.lower() == "diplomacy" for tag in taxonomy["tags"]) == 1
            assert '<meta name="referrer" content="strict-origin">' in desk
            assert desk.count("data-google-login") == int(route == "profile")
            assert f'class="pub-brand" href="{prefix}/"' in desk and "perspectives/desk.css" in desk
            assert 'id="pub-nav"' in desk and 'perspectives/masthead.css' in desk
            assert 'perspectives/journal.js' in desk and 'js/navigation.js' not in desk
            for target in ("articles", "topics", "about", "publish"):
                assert f'href="{prefix}/{target}/"' in desk
            assert 'href="/authors/"' in desk
    assert (publication / 'assets/js/desk-routes.js').is_file()
    assert (publication / 'assets/js/article-topics.js').is_file()
    for module in ("library-index", "writing-details", "writing-library", "writing-room", "writing-controls", "writing-tools"):
        assert (publication / f"assets/js/{module}.js").is_file()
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
    assert "Sign in with Google" in page(publication, "publish")
    assert 'href="https://ilyasferozi.me/contact/?topic=pitch"' in page(publication, "publish")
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
    article = page(publication, "blogs/guest-essay")
    schema = json.loads(re.search('<script type="application/ld\\+json">(.*?)</script>', article, re.S)[1])
    assert schema["url"] == ORIGIN + "/blogs/guest-essay/"
    assert schema["articleSection"] == "Environment & Climate"
    assert schema["keywords"] == ["Diplomacy", "Coastal Cities"]
    assert schema["author"]["name"] == "Test Writer"
    assert schema["author"]["url"] == ORIGIN + "/authors/writer/"
    assert schema["publisher"]["url"] == ORIGIN + "/"
    assert schema["copyrightHolder"]["@id"] == schema["author"]["@id"]
    assert "© 2024 Test Writer" in article
    assert "© 2024 Former Author" in page(publication, "blogs/retained")
    assert 'Title owner' not in article
    assert urls(publication) == {ORIGIN + route for route in [
        "/", "/articles/", "/topics/", "/topics/ports-and-coastal-livelihoods/", "/about/", "/publish/", "/authors/", "/authors/writer/",
        "/blogs/guest-essay/", "/blogs/guest-markdown/", "/blogs/retained/"]}

    cutover = base / "cutover.yml"
    cutover.write_text("perspectives_url: " + ORIGIN)
    build("_config.yml," + str(cutover), live)
    for site, origin, suffix, custom, default in [
        (live, PORTFOLIO, " | Mohammad Ilyas · International Relations", "owner-first", "owner-last"),
        (publication, ORIGIN, " · Perspectives", "guest-markdown", "guest-essay")
    ]:
        check_search_metadata(site, custom, origin, suffix, seo_title, seo_description)
        check_search_metadata(site, default, origin, suffix, "Title " + default, "A sample for the test")
    assert json.loads((live / "perspectives/search.json").read_text()) == {}
    assert PORTFOLIO + "/blogs/owner-last/" in urls(live)
    assert not any("restricted-" in url for url in urls(live))
    assert "Excluded " not in page(live, "blogs")
    for folder, origin, slugs in [
        (publication, ORIGIN, ["guest-essay", "guest-markdown", "retained"]),
        (live, PORTFOLIO, ["owner-last", "owner-mid", "owner-first", "custom"])
    ]:
        feed = ElementTree.parse(folder / "feed.xml")
        links = [node.text for node in feed.findall("./channel/item/link")]
        assert links == [origin + "/blogs/" + slug + "/" for slug in slugs], links
    assert "noindex" in page(publication, "reading-list")
    assert 'name="twitter:image"' in page(live, "")
    assert 'property="og:image:alt" content="Portrait of Mohammad Ilyas"' in page(live, "")
    assert f'content="0; url={ORIGIN}/publish/"' in page(live, "perspectives/write-for-us")
    assert f'content="0; url={ORIGIN}/publish/"' in page(live, "perspectives/publish")
    assert f'href="{ORIGIN}/"' in page(live, "")
    assert f'href="{ORIGIN}/profile/#settings"' in page(live, "")
    assert 'href="/profile/#settings"' in page(publication, "")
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
    for ext in ["js", "css"]:
        assert (publication / f"assets/{ext}/writing-steps.{ext}").is_file()
    for route in ("write", "contribute"):
        desk = page(publication, route)
        assert "writing-steps.css" in desk and 'id="room-image"' in desk
        assert 'id="article-upload"' not in desk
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
