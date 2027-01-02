"""Build the offline setup file solely from reviewed local sources."""
import hashlib
import json
from pathlib import Path
import sys

folder = Path(__file__).resolve().parent
sources = {k: (folder / name).read_text() for k, name in [
    ("manifest", "appsscript.json"), ("backup", "DailyBackup.gs"),
    ("timer", "../publisher/BackupTimer.gs")]}
# TweetNaCl.js 1.0.3 nacl-fast.min.js as published to npm. See TWEETNACL-LICENSE.txt.
vendor = sources["backup"].split("  const self = {};\n", 1)[1].split("\n  return self.nacl;", 1)[0]
if hashlib.sha256(vendor.encode()).hexdigest() != "3ec535c004aeeb225785d8e93fb33bf99f52e399bd7dfc01969b5629baea5131":
    sys.exit("Unexpected TweetNaCl.js bundle")
template = (folder / "setup.template.html").read_text()
embedded = json.dumps(sources, ensure_ascii=True).replace("<", r"\u003c")
page = template.replace("@@SOURCES@@", embedded).replace("@@NACL@@", vendor)
out = folder / "setup.html"
if "--check" in sys.argv:
    if page != out.read_text():
        sys.exit("Run python3 scripts/daily/build-setup.py to regenerate setup.html")
else:
    out.write_text(page)
