"""Owner-operated encrypted Firestore snapshots and a loopback-only recovery drill."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

SOURCE = "projects/my-website-86ff5/databases/(default)/documents"
STAGING = "projects/demo-desk-recovery/databases/(default)/documents"
ROOTS = ("deskAccounts", "deskCheck", "deskEvents", "deskJobs", "deskMail",
         "deskProfiles", "deskSubmissions", "deskSystem")
# Group queries include descendants even when the parent document no longer exists.
GROUPS = {"library": "deskAccounts", "preferences": "deskAccounts",
          "media": "deskSubmissions", "parts": "deskJobs"}
FORMAT = "perspectives-firestore-v1"
PAGE_SIZE = 25
MAX_BYTES = 64 * 1024 * 1024
ARCHIVE = re.compile(r"desk-\d{8}T\d{12}Z\.json\.gpg")
GPG = ["gpg", "--no-options", "--batch", "--no-tty", "--no-auto-key-locate"]


class BackupError(Exception):
    """Use fixed descriptions only. Do not log document paths, data or identities."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise BackupError("Unexpected redirect. Check the endpoint locally.")


def encode(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


def request(url, body, token):
    # Never send a recovery request, including its private contents, via a proxy.
    client = build_opener(NoRedirect, ProxyHandler({}))
    req = Request(url, data=encode(body), headers={"Content-Type": "application/json",
                                                  "Authorization": "Bearer " + token})
    with client.open(req, timeout=60) as response:
        return json.load(response)


def collection(path):
    parts = path.split("/")
    if any(not part or part in (".", "..") for part in parts):
        raise BackupError("Invalid document name.")
    if len(parts) == 2 and parts[0] in ROOTS:
        return parts[0]
    if len(parts) == 4 and GROUPS.get(parts[2]) == parts[0]:
        return parts[2]
    raise BackupError("Unexpected collection. Review the backup schema before continuing.")


def snapshot(read, limit):
    # A common server read time keeps split drafts and their headers consistent.
    probe = read("batchGet", {"documents": [SOURCE + "/deskSystem/publisher"]})
    stamp = probe[0]["readTime"]
    documents = {}
    size = 0
    for group in (*ROOTS, *GROUPS):
        query = {"from": [{"collectionId": group, "allDescendants": group in GROUPS}],
                 "orderBy": [{"field": {"fieldPath": "__name__"}, "direction": "ASCENDING"}]}
        while True:
            query["limit"] = min(PAGE_SIZE, limit - len(documents) + 1)
            rows = read("runQuery", {"structuredQuery": query, "readTime": stamp})
            page = [row["document"] for row in rows if "document" in row]
            for doc in page:
                name = doc["name"]
                path = name.removeprefix(SOURCE + "/")
                if path == name or collection(path) != group or path in documents:
                    raise BackupError("Unexpected document or repeated query page.")
                size += len(encode(doc))
                if len(documents) >= limit or size > MAX_BYTES:
                    raise BackupError("Snapshot limit reached. Check Firestore usage before increasing the budget.")
                # Keep Firestore's JSON value tags, including byte strings and 64-bit integers.
                documents[path] = doc.get("fields", {})
            if len(page) < query["limit"]:
                break
            query["startAt"] = {"before": False, "values": [{"referenceValue": page[-1]["name"]}]}
    return {"format": FORMAT, "source": SOURCE, "readTime": stamp,
            "count": len(documents), "documents": documents}


def validate(data):
    docs = data["documents"]
    if (data["format"] != FORMAT or data["source"] != SOURCE or not isinstance(docs, dict)
            or not docs or data["count"] != len(docs) or not data["readTime"]):
        raise BackupError("Empty or invalid snapshot. Existing backups have been preserved.")
    for path, fields in docs.items():
        collection(path)
        if not isinstance(fields, dict):
            raise BackupError("Invalid Firestore document.")
    return docs


def private_directory(folder):
    folder = folder.expanduser().resolve()
    if any((base / ".git").is_file() or (base / ".git/HEAD").is_file() for base in (folder, *folder.parents)):
        raise BackupError("Choose a private directory outside all repositories.")
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if folder.stat().st_uid != os.getuid() or folder.stat().st_mode & 0o077:
        raise BackupError("The backup directory must belong to you and have mode 700.")
    return folder


def archive(folder, recipient, keep, data):
    validate(data)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    target = folder / ("desk-" + stamp + ".json.gpg")
    # Only ciphertext is written to disk. Publish atomically before rotating older files.
    with tempfile.NamedTemporaryFile(dir=folder) as output:
        subprocess.run([*GPG, "--trust-model", "always", "--recipient", recipient, "--encrypt"],
                       input=encode(data), stdout=output, check=True)
        os.fsync(output.fileno())
        if not os.fstat(output.fileno()).st_size:
            raise BackupError("GnuPG produced no encrypted data.")
        os.link(output.name, target)
    older = sorted(p for p in folder.iterdir() if ARCHIVE.fullmatch(p.name) and p < target)
    for path in older[:max(0, len(older) + 1 - keep)]:
        path.unlink()
    return target.name


def drill(data, port):
    """Recreate records only in an explicitly requested local demo project."""
    documents = validate(data)
    if not 1024 <= port <= 65535:
        raise BackupError("Choose an unprivileged loopback emulator port.")
    url = f"http://127.0.0.1:{port}/v1/{STAGING}"
    # The emulator accepts the documented local admin placeholder. No cloud token here.
    def call(method, body):
        return request(url + ":" + method, body, "owner")

    if call("listCollectionIds", {"pageSize": 1}).get("collectionIds"):
        raise BackupError("Start a fresh, empty emulator before the drill.")
    entries = list(documents.items())
    for start in range(0, len(entries), 5):
        batch = {STAGING + "/" + path: fields for path, fields in entries[start:start + 5]}
        writes = [{"update": {"name": name, "fields": fields}, "currentDocument": {"exists": False}}
                  for name, fields in batch.items()]
        call("commit", {"writes": writes})
        rows = call("batchGet", {"documents": list(batch)})
        recovered = {row["found"]["name"]: row["found"].get("fields", {}) for row in rows}
        if recovered != batch:
            raise BackupError("Restored data did not match. Discard this emulator and investigate.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    save = commands.add_parser("save", help="Read Firestore and encrypt a private snapshot")
    save.add_argument("--directory", type=Path, default=Path.home() / ".local/share/ilyas-backups")
    save.add_argument("--max-documents", type=int, default=5000)
    save.add_argument("--keep", type=int, default=14)
    for name in ("verify", "drill"):
        sub = commands.add_parser(name)
        sub.add_argument("archive", type=Path)
        if name == "drill":
            sub.add_argument("--emulator-port", type=int, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    if args.command == "save":
        if args.keep < 2 or args.max_documents < 1:
            parser.error("Keep at least two snapshots and allow at least one document.")
        folder = private_directory(args.directory)
        recipient = os.environ.get("DESK_RECIPIENT", "")
        if not re.fullmatch("[0-9A-Fa-f]{40}|[0-9A-Fa-f]{64}", recipient):
            raise BackupError("Set DESK_RECIPIENT to the full fingerprint of an encryption key.")
        subprocess.run([*GPG, "--list-keys", "--", recipient], stdout=subprocess.DEVNULL, check=True)
        token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
        def read(method, body):
            return request("https://firestore.googleapis.com/v1/" + SOURCE + ":" + method, body, token)
        data = snapshot(read, args.max_documents)
        print("Encrypted", data["count"], "documents in", archive(folder, recipient, args.keep, data))
    else:
        content = subprocess.check_output([*GPG, "--max-output", str(MAX_BYTES + 1024),
                                           "--decrypt", "--", str(args.archive)])
        data = json.loads(content)
        validate(data)
        if args.command == "drill":
            drill(data, args.emulator_port)
        print(args.command, "passed for", data["count"], "documents at", data["readTime"])


if __name__ == "__main__":
    try:
        main()
    except BackupError as error:
        sys.exit(str(error))
    except HTTPError as error:
        sys.exit(f"Firestore returned HTTP {error.code}. Check access, quota and the selected operation.")
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, IndexError, TypeError):
        sys.exit("Backup operation failed. Check the local tools, sign-in, archive and storage.")
