"""Build rich and legacy author profiles, then verify their public projection.

Run with the repository Ruby bundle available: python3 scripts/perspectives/check-authors.py.
Optional AUTHOR_PROFILE_CHECK_DIR preserves the built fixture for browser checks.
"""
from pathlib import Path
import json
import os
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from xml.etree import ElementTree

from export import export, ORIGIN

REPO = Path.cwd()


def page(root, route):
    return (root / route / "index.html").read_text()


with TemporaryDirectory() as temporary:
    root = Path(temporary)
    source, built, exported = [root / key for key in ("source", "built", "exported")]
    shutil.copytree(REPO, source, ignore=shutil.ignore_patterns(
        ".git", "vendor", "node_modules", "_site", ".jekyll-cache", "__pycache__", ".bundle"))
    # Use the same validated publication path as the real publisher. Private
    # fields must be absent from the source files as well as the rendered HTML.
    module = (REPO / "assets/js/contributor-data.js").as_uri()
    schema = (REPO / "assets/js/author-profile-data.js").as_uri()
    generator = f"""
      import {{profileFile}} from {json.dumps(module)};
      import {{collectionSpecs}} from {json.dumps(schema)};
      const data={{name:'Dr. Mira Rahman',headline:'Researcher in climate policy and coastal communities',
        bio:'I study how coastal communities adapt to environmental change. My writing connects research with public policy.',
        institution:'Example Institute',interests:'Climate, Governance',website:'https://example.com/',
        details:{{schemaVersion:2,identity:{{shortBio:'Research, ideas, and practical questions about our changing coast.',
          currentRole:'Research fellow',highlights:'Coastal policy research\\nCommunity-led adaptation',
          disclosures:'Affiliation supplied by the author.'}},
          expertise:{{domains:'Climate, Governance',languages:'English, Urdu'}},
          contact:{{professionalEmail:'private-contact@example.org',availability:'Open to research collaboration'}},
          visibility:{{}}, featuredArticles:['/blogs/essay01/','/blogs/unrelated/']}}}};
      for(const spec of collectionSpecs){{
        data.details[spec.key]=[Object.fromEntries(spec.fields.map(field=>[field.key,
          field.type==='url'?'https://example.com/'+field.key:field.key==='description'?'<script>unsafe()</script> A public description.':
          field.key==='year'?'2024':field.key==='start'?'2022':field.key==='end'?'Present':
          field.key==='title'?spec.label+' example':'Example '+field.key]))];
      }}
      data.details.education.push({{degree:'Hidden qualification',institution:'PRIVATE EDUCATION',visibility:'private'}});
      const rich=profileFile({{handle:'fixture-writer'}},data);
      const basic=profileFile({{handle:'new-writer'}},{{name:'New Writer',headline:'Independent writer',bio:'An introduction.'}});
      console.log(JSON.stringify([rich,basic]));
    """
    files = json.loads(subprocess.run(["node", "--input-type=module", "-e", generator],
        text=True, capture_output=True, check=True).stdout)
    for profile in files:
        for item in [profile, *profile["pages"]]:
            assert "private-contact@example.org" not in item["text"]
            assert "PRIVATE EDUCATION" not in item["text"]
            path = source / item["path"]
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(item["text"])
    posts = source / "_posts"
    posts.mkdir(exist_ok=True)
    for number in range(1, 13):
        (posts / f"2024-01-{number:02}-essay{number:02}.md").write_text(
            "---\nlayout: post\n" + f"title: Coastal essay {number:02}\nauthor_handle: fixture-writer\n"
            + f"domain: {'Climate' if number % 2 else 'Governance'}\ntags: [Research, Policy]\n"
            + "description: Notes from coastal policy research.\n---\nPublic article.\n")
    flags = ["published: false", "private: true", "noindex: true", "hidden: true", "unlisted: true",
             "draft: true", "listed: false", "public: false", "visibility: private", "status: unpublished"]
    for number, flag in enumerate(flags, 1):
        (posts / f"2023-01-{number:02}-restricted{number}.md").write_text(
            f"---\nlayout: post\ntitle: SECRET ARTICLE {number}\nauthor_handle: fixture-writer\n{flag}\n---\nHidden.\n")
    (posts / "2024-01-14-unrelated.md").write_text(
        "---\nlayout: post\ntitle: OTHER AUTHOR ARTICLE\nauthor_handle: someone-else\n---\nAnother author.\n")
    subprocess.run(["bundle", "exec", "jekyll", "build", "--destination", str(built), "--config", str(REPO / "_config.yml") + "," +
        str(REPO / "scripts/perspectives/standalone.yml")],
        cwd=source, env={**os.environ, "BUNDLE_GEMFILE": str(REPO / "Gemfile")}, check=True)
    export(built, exported)
    pages = {section: page(exported, "authors/fixture-writer/" + section)
             for section in ("", "writing", "background", "work", "connect")}
    for section, html in pages.items():
        assert f'href="{ORIGIN}/authors/fixture-writer/{section + "/" if section else ""}"' in html
        assert 'aria-label="Author profile pages"' in html
        assert html.count('aria-current="page"') == 2  # Publication and author navigation.
        assert "private-contact@example.org" not in html and "PRIVATE EDUCATION" not in html
        assert "SECRET ARTICLE" not in html and "OTHER AUTHOR ARTICLE" not in html
        assert "<script>unsafe()</script>" not in html
        assert "author.css" in html and "authors.js" in html
        schemas = re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
        assert any(json.loads(value)["@type"] == "ProfilePage" for value in schemas)
    assert "12 published articles" in pages[""]
    assert "Selected writing" in pages[""] and "Coastal essay 01" in pages[""]
    assert pages["writing"].count("data-author-article") == 12
    assert "&lt;script&gt;unsafe()&lt;/script&gt;" in pages["background"]
    catalog = json.loads((REPO / "_data/author_profile.json").read_text())
    for spec in catalog["collections"]:
        target = "background" if spec["section"] == "background" else "connect" if spec["section"] == "connect" else "work"
        assert f'id="{spec["key"]}"' in pages[target], spec["key"]
    basic = page(exported, "authors/new-writer")
    nav = basic.split('aria-label="Author profile pages"', 1)[1].split("</nav>", 1)[0]
    assert "Work &amp; recognition" not in nav and ">Connect</a>" not in nav and ">Writing</a>" not in nav
    assert "No articles published yet." in basic
    directory = page(exported, "authors")
    assert "data-directory-filters" in directory and 'data-author-card' in directory
    sitemap = {value.text for value in ElementTree.parse(exported / "sitemap.xml").findall(".//{*}loc")}
    assert ORIGIN + "/authors/fixture-writer/work/" in sitemap
    assert ORIGIN + "/contribute/" not in sitemap
    assert not any("restricted" in url for url in sitemap)
    assert "SECRET ARTICLE" not in (exported / "feed.xml").read_text()
    public_index = (exported / "search.json").read_text()
    for private in ("SECRET ARTICLE", "private-contact@example.org", "PRIVATE EDUCATION"):
        assert private not in public_index
    assert len(json.loads(public_index)["articles"]) == 13
    if destination := os.environ.get("AUTHOR_PROFILE_CHECK_DIR"):
        shutil.copytree(exported, Path(destination), dirs_exist_ok=True)
    print("Author profiles: all five pages, complete catalog, legacy data, privacy, and export checks passed.")
