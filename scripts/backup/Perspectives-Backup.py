#!/usr/bin/env python3
"""Perspectives owner backup. Run with Python 3.10+ in your private Google Cloud Shell.

Default mode checks billing, snapshots the editorial collections, encrypts and
tests the restore in a disposable emulator. --rules checks the active release.
--demo uses only synthetic data. --verify rechecks an encrypted file.
No production writes, deployments, service activation or billing changes.
The free-tier guard requires explicit confirmation from Google's Billing API.
This snapshot does not include local browser drafts, Firebase Auth, IAM or indexes.

Snapshot format and restore drill from ilyasferozi121-svg/Ilyasferozi.me
revision bd921a2d9374abec271cee47e43e8ca5f11c94bc, scripts/backup/desk_backup.py.
The rules comparison is pinned to this release and its predecessor.
"""
import base64
import getpass
import hashlib
import io
import platform
import secrets
import shutil
import socket
import tarfile
import time
from contextlib import contextmanager
from urllib.request import urlopen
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



PROJECT = "my-website-86ff5"
PROJECT_NUMBER = "1064353826809"
OWNER_DIGEST = "5283f1a967af3e5354b89bd67c182aafcb39b0c3042e877e192db8deb4853f94"
CURRENT_RULES = "3feb3782f21bc65a8e969dd63af2ca9af0e9471f780d211263af33a3bd2c8590"
PRIOR_RULES = "c8dcb76e8681ba662a38a4a71266b832f8967316cbb9cbefd0b2687ec0d3ab9a"
# Locked emulator tarballs and integrity digests from scripts/firebase/package-lock.json.
PACKAGES = {
    "darwin-arm64": [
        "https://registry.npmjs.org/@hidane-dev/darwin-arm64/-/darwin-arm64-0.7.0.tgz",
        "UIG6tN9VdZD8D4N1tPJRBNXiYfL6UOvjMV5U72q5bWhvoKFBk03NxPOWkwFv3ER8xmejbFYi5a90hQ4k0lPDrA=="
    ],
    "darwin-x64": [
        "https://registry.npmjs.org/@hidane-dev/darwin-x64/-/darwin-x64-0.7.0.tgz",
        "6Wtd/HThtQojw5s7HDhooWHqP6ihPNluumArnKwtfdgao9kh2GWllMFwKI4nTRyVz2KfYU1gn0fodQDJXARMDw=="
    ],
    "linux-arm64": [
        "https://registry.npmjs.org/@hidane-dev/linux-arm64/-/linux-arm64-0.7.0.tgz",
        "XDXl6dxMUp3d2ill3VT5W0/0Ij74/eQfdNVvpLZ69l/mk/yaZtPcZ/5bP5AXiwJNYWALju0lGa6KUs19OilcGg=="
    ],
    "linux-x64": [
        "https://registry.npmjs.org/@hidane-dev/linux-x64/-/linux-x64-0.7.0.tgz",
        "dwv4EtOAfjuO89CnThkSgHKglL28RoNoKAw+bfC3icBafprHUleEFt3fggWgQm61YDy8OhBk9X+hQ/funyln0A=="
    ],
    "win32-x64": [
        "https://registry.npmjs.org/@hidane-dev/win32-x64/-/win32-x64-0.7.0.tgz",
        "QIAQfWmcZHsaXj8WqR2YZuxZdIIv5jxRVJhYGbr66ZPetOfFUcDneIWd3bcC6xZPLkVd1rh4WeLT0bfveltYig=="
    ]
}


def google_read(url, token):
    client = build_opener(NoRedirect, ProxyHandler({}))
    req = Request(url, headers={"Authorization": "Bearer " + token})
    with client.open(req, timeout=25) as response:
        return json.load(response)


def sign_in():
    if not shutil.which("gcloud"):
        raise BackupError("Open Google Cloud Shell as the project owner or install the Google Cloud CLI.")
    print("Authorise Google Cloud Shell if asked. Checking project", PROJECT, flush=True)
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    if not token:
        raise BackupError("Google sign-in is required. No database request was made.")
    return token


def free_project(token):
    try:
        url = "https://cloudbilling.googleapis.com/v1/projects/" + PROJECT + "/billingInfo"
        info = google_read(url, token)
    except (OSError, ValueError, BackupError) as exc:
        raise BackupError("STOP. Cannot confirm that billing is off. No Firestore data was read. "
                          "Check the Firebase plan and your project access. Do not enable billing.") from exc
    if (not isinstance(info, dict) or info.get("projectId") != PROJECT
            or info.get("billingEnabled") is not False or info.get("billingAccountName")):
        raise BackupError("STOP. The project has a billing account or Google did not confirm billing is off. "
                          "No Firestore data was read. Do not change plans.")
    print("Google reports no billing account and billing is off.")


def rules_status(source):
    content = source.replace("\r\n", "\n").strip()
    owner = re.search(r"function ownerId\(\) \{ return '([\w-]{1,128})'; \}", content, re.ASCII)
    if owner and owner[1] != "REVIEWER_UID":
        check = hashlib.sha256(("reviewer/" + owner[1]).encode()).hexdigest()
        if check == OWNER_DIGEST:
            normalized = content[:owner.start(1)] + "REVIEWER_UID" + content[owner.end(1):]
            digest = hashlib.sha256(normalized.encode()).hexdigest()
            if digest == CURRENT_RULES:
                return "MATCH. The active owner rules match PR #18. No update needed."
            if digest == PRIOR_RULES:
                return "PREVIOUS. The active owner rules match the release before PR #18."
    return "REVIEW. The live rules are different or customized. Keep them until you review the differences."


def live_rules(token):
    root = "https://firebaserules.googleapis.com/v1/"
    release = root + "projects/" + PROJECT + "/releases/cloud.firestore"
    try:
        name = google_read(release, token)["rulesetName"]
        if not re.fullmatch(r"projects/(" + PROJECT + "|" + PROJECT_NUMBER + r")/rulesets/[\w-]+", name):
            raise ValueError
        files = google_read(root + name, token)["source"]["files"]
        if (len(files) != 1 or not isinstance(files[0]["content"], str) or not files[0]["content"].strip()
                or google_read(release, token)["rulesetName"] != name):
            raise ValueError
        return files[0]["content"]
    except (KeyError, IndexError, ValueError, TypeError, OSError, BackupError):
        return None


def show_status(rules):
    print("Rules:", rules_status(rules) if rules else
          "UNKNOWN. Save the live rules manually in Firebase and use Compare rules in Perspectives.")


def emulator_binary(folder):
    system = platform.system().lower()
    machine = {"aarch64": "arm64", "arm64": "arm64", "x86_64": "x64"}.get(platform.machine().lower())
    name = system + "-" + str(machine)
    if system not in ("linux", "darwin") or name not in PACKAGES:
        raise BackupError("Run this in Google Cloud Shell on a supported Linux host.")
    url, integrity = PACKAGES[name]
    print("Preparing the temporary restore test. Fetching the pinned Hidane 0.7.0 emulator from npm.")
    with urlopen(url, timeout=75) as response:
        raw = response.read(24 * 1024 * 1024)
    if hashlib.sha512(raw).digest() != base64.b64decode(integrity, validate=True):
        raise BackupError("Emulator download failed the integrity check. Nothing was run.")
    binary = folder / "hidane"
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as pkg:
        info = pkg.getmember("package/bin/hidane")
        if not info.isfile() or not 0 < info.size < 100 * 1024 * 1024:
            raise BackupError("Unexpected emulator package.")
        with pkg.extractfile(info) as src, binary.open("xb") as dest:
            shutil.copyfileobj(src, dest)
    binary.chmod(0o700)
    return binary


@contextmanager
def emulator(binary):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    proc = subprocess.Popen([str(binary), "--host", "127.0.0.1", "--port", str(port),
                             "--project_id", "demo-desk-recovery"],
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            cwd=binary.parent, env={"HOME": str(binary.parent), "PATH": os.defpath})
    try:
        for _ in range(120):
            if proc.poll() is not None:
                break
            try:
                socket.create_connection(("127.0.0.1", port), timeout=0.5).close()
            except OSError:
                time.sleep(0.05)
                continue
            if proc.poll() is None:
                yield port
                return
            break
        raise BackupError("The local simulator could not start. Use a private Google Cloud Shell.")
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()


def phrase(confirm):
    if not sys.stdin.isatty():
        raise BackupError("Use a private, interactive terminal. Never put a passphrase on a command line.")
    if confirm:
        print("Create a unique backup passphrase with at least 16 characters. Store it in your password manager.")
        print("This is separate from your Google password. Typing is hidden.")
    secret = getpass.getpass("Backup passphrase: ")
    if not secret or len(secret.encode()) > 512 or any(x in secret for x in "\n\r\x00"):
        raise BackupError("Enter a non-empty passphrase of up to 512 bytes.")
    if confirm and (len(secret) < 16 or secret != getpass.getpass("Repeat backup passphrase: ")):
        raise BackupError("The passphrases differ or are too short. Run again before backing up.")
    return secret.encode()


def gpg_bytes(folder, data, password, decrypt=False):
    # The passphrase goes through an anonymous pipe. No arguments, files or logs contain it.
    read_fd, write_fd = os.pipe()
    try:
        with os.fdopen(write_fd, "wb") as pipe:
            pipe.write(password + b"\n")
        command = [*GPG, "--homedir", str(folder), "--pinentry-mode", "loopback",
                   "--no-symkey-cache", "--passphrase-fd", str(read_fd), "--output", "-"]
        if decrypt:
            command.extend(["--max-output", str(MAX_BYTES + 1024), "--decrypt"])
        else:
            command.extend(["--cipher-algo", "AES256", "--symmetric"])
        result = subprocess.run(command, input=data, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, pass_fds=(read_fd,), timeout=160)
        if result.returncode or not result.stdout:
            raise BackupError("Could not open the encrypted copy. Check the passphrase and file." if decrypt
                              else "GnuPG could not encrypt the snapshot. Check your GnuPG installation.")
        return result.stdout
    finally:
        os.close(read_fd)


def encrypted_copy(destination, scratch, raw, password):
    data = gpg_bytes(scratch, raw, password)
    with tempfile.NamedTemporaryFile(dir=destination.parent) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
        opened = gpg_bytes(scratch, Path(f.name).read_bytes(), password, decrypt=True)
        if opened != raw:
            raise BackupError("Backup verification failed. Existing files were preserved.")
        os.link(f.name, destination)
    return opened


def check_copy(data, binary):
    validate(data)
    with emulator(binary) as port:
        drill(data, port)
    print("RESTORE PASSED.", data["count"], "documents checked using a disposable emulator.")
    print("No production data was written.")


def perform_backup(output, scratch, binary, password, data, rules):
    validate(data)
    date = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    dest = output / ("desk-" + date + ".json.gpg")
    decoded = encrypted_copy(dest, scratch, encode(data), password)
    print("Verified encrypted database copy:", dest)
    files = [dest]
    if rules:
        rule_path = output / ("firestore-" + date + ".rules.gpg")
        encrypted_copy(rule_path, scratch, rules.encode(), password)
        files.append(rule_path)
        print("Verified encrypted rules copy:", rule_path)
    check_copy(json.loads(decoded), binary)
    return files


def synthetic():
    entries = {name + "/example": {"text": {"stringValue": "sample"}} for name in ROOTS}
    for group, parent in GROUPS.items():
        entries[parent + "/example/" + group + "/row"] = {"data": {"bytesValue": "AQID"}}
    return {"source": SOURCE, "format": FORMAT, "count": len(entries), "documents": entries,
            "readTime": "2026-01-01T00:00:00Z"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    options = parser.add_mutually_exclusive_group()
    options.add_argument("--demo", action="store_true", help="Test with fake records and no Google sign-in")
    options.add_argument("--rules", action="store_true", help="Only read and compare live Firestore rules")
    options.add_argument("--verify", type=Path, help="Decrypt and test an existing .json.gpg file in the emulator")
    parser.add_argument("--max-documents", type=int, default=5000, help="Lower the snapshot cap if needed")
    args = parser.parse_args()
    if not 1 <= args.max_documents <= 5000:
        parser.error("Use a document cap between 1 and 5000.")
    os.umask(0o077)
    if args.rules:
        rules = live_rules(sign_in())
        show_status(rules)
        return 0 if rules and rules_status(rules).startswith("MATCH.") else 2
    if not shutil.which("gpg") or sys.platform == "win32":
        raise BackupError("Run this in Google Cloud Shell with GnuPG 2.2.8 or later.")
    if args.verify and (not args.verify.is_file() or args.verify.stat().st_size > MAX_BYTES + 1048576):
        raise BackupError("Choose an encrypted database file from this backup tool.")
    copying = not (args.verify or args.demo)
    if copying:
        print("One private snapshot of the default Firestore database. No schedules or billing changes.")
        print("The cap is", args.max_documents, "documents plus a check for overflow, a timestamp and query overhead.")
        token = sign_in()
        free_project(token)
        output = private_directory(Path.home() / "perspectives-private")
    with tempfile.TemporaryDirectory(prefix=".desk-", dir=Path.home()) as temp:
        scratch = Path(temp)
        binary = emulator_binary(scratch)
        if args.demo:
            print("DEMO only. All records, passphrases and files for this test are temporary.")
            perform_backup(scratch, scratch, binary, secrets.token_hex(24).encode(), synthetic(),
                           "synthetic rules")
            print("Demo finished. No live backup was made.")
            return 0
        password = phrase(confirm=copying)
        if args.verify:
            decoded = gpg_bytes(scratch, args.verify.read_bytes(), password, decrypt=True)
            check_copy(json.loads(decoded), binary)
            return 0
        rules = live_rules(token)
        show_status(rules)
        # Reconfirm the plan immediately before the first database request.
        free_project(token)
        print("Reading the editorial collections at a common timestamp. Please wait.", flush=True)

        def read(method, body):
            if method not in ("batchGet", "runQuery"):
                raise BackupError("Only read operations are supported.")
            return request("https://firestore.googleapis.com/v1/" + SOURCE + ":" + method, body, token)

        data = snapshot(read, args.max_documents)
        files = perform_backup(output, scratch, binary, password, data, rules)
    print("SAVE THESE ENCRYPTED FILES on a private device. Keep your passphrase separately.")
    if shutil.which("cloudshell"):
        print("In Cloud Shell, run the following line to download the files.")
        print("cd ~ && cloudshell download " + " ".join(str(f.relative_to(Path.home().resolve())) for f in files))
    if not rules:
        print("Also copy the published rules from Firebase into a private file before changing anything.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except BackupError as exc:
        sys.exit(str(exc))
    except HTTPError as exc:
        sys.exit(f"HTTP {exc.code}. Check access, network and free quota. No live data was changed.")
    except (KeyboardInterrupt, EOFError):
        sys.exit("Stopped. No live data was changed.")
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, IndexError, TypeError, tarfile.TarError):
        sys.exit("Stopped. Check Google sign-in, network, file permissions, free quota and tool versions.")
