"""Only synthetic rows, temporary files and an optional loopback emulator."""
import json
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import desk_backup as backup

REPO = Path(__file__).resolve().parents[2]
HIDANE = REPO / "scripts/firebase/node_modules/hidane/bin/hidane.js"
STAMP = "2026-01-01T00:00:00Z"
TYPED = {"compressed": {"bytesValue": "AQID"}, "time": {"timestampValue": STAMP},
         "fields": {"mapValue": {"fields": {"version": {"integerValue": "9007199254740993"}}}}}


def fixture():
    docs = {root + "/sample": TYPED for root in backup.ROOTS}
    # Include descendants whose immediate parent is absent.
    docs.update({parent + "/writer/" + group + "/part-v2": TYPED
                 for group, parent in backup.GROUPS.items()})
    docs.update({"deskEvents/event-" + str(i): {} for i in range(backup.PAGE_SIZE + 1)})
    return {"format": backup.FORMAT, "source": backup.SOURCE, "readTime": STAMP,
            "count": len(docs), "documents": docs}


class Backups(unittest.TestCase):
    def test_schema_coverage(self):
        rules = (REPO / "assets/desk.rules").read_text()
        paths = re.findall(r"match /(\S+) \{", rules)
        names = {key for path in paths for key in path.split("/")[::2]}
        self.assertFalse(names - {"databases", "documents"} - set(backup.ROOTS) - set(backup.GROUPS))

    def test_stable_read_time_and_name_cursor(self):
        expected = fixture()

        def read(method, body):
            if method == "batchGet":
                return [{"readTime": STAMP}]
            self.assertEqual(method, "runQuery")
            self.assertEqual(body["readTime"], STAMP)
            query = body["structuredQuery"]
            selector = query["from"][0]
            group = selector["collectionId"]
            self.assertEqual(selector["allDescendants"], group in backup.GROUPS)
            self.assertEqual(query["orderBy"][0]["field"]["fieldPath"], "__name__")
            cursor = query.get("startAt", {})
            self.assertFalse(cursor.get("before"))
            after = cursor["values"][0]["referenceValue"] if cursor else ""
            docs = [{"name": backup.SOURCE + "/" + path, "fields": fields}
                    for path, fields in sorted(expected["documents"].items())
                    if path.split("/")[-2] == group and backup.SOURCE + "/" + path > after]
            return [{"document": doc} for doc in docs[:query["limit"]]] + [{"readTime": STAMP}]

        self.assertEqual(backup.snapshot(read, expected["count"]), expected)
        with self.assertRaisesRegex(backup.BackupError, "limit"):
            backup.snapshot(read, 2)

    def test_private_atomic_retention(self):
        with tempfile.TemporaryDirectory() as folder:
            path = backup.private_directory(Path(folder))
            previous = path / "desk-20230101T000000000000Z.json.gpg"
            previous.touch()
            other = path / "personal.gpg"
            other.touch()
            with patch("subprocess.run", side_effect=OSError):
                with self.assertRaises(OSError):
                    backup.archive(path, "A" * 40, 2, fixture())
            self.assertEqual(set(path.iterdir()), {previous, other})

            def fake_encrypt(cmd, *, input, stdout, check):
                self.assertIn("--encrypt", cmd)
                self.assertIn("--recipient", cmd)
                self.assertTrue(check)
                self.assertEqual(json.loads(input), fixture())
                stdout.write(b"mock-encrypted")
                stdout.flush()

            with patch("subprocess.run", side_effect=fake_encrypt):
                backup.archive(path, "A" * 40, 2, fixture())
                latest = backup.archive(path, "A" * 40, 2, fixture())
            self.assertFalse(previous.exists())
            self.assertTrue(other.exists())
            self.assertEqual((path / latest).read_bytes(), b"mock-encrypted")
            self.assertEqual((path / latest).stat().st_mode & 0o077, 0)
            (path / ".git").write_text("gitdir: mock-worktree")
            with self.assertRaises(backup.BackupError):
                backup.private_directory(path / "private")

    @patch("desk_backup.request")
    def test_refuse_partial_or_misdirected_recovery(self, request):
        for data in [dict(fixture(), count=0), dict(fixture(), source="other"),
                     dict(fixture(), documents={"deskJobs/test/unknown/part": {}}, count=1)]:
            with self.assertRaises(backup.BackupError):
                backup.drill(data, 9780)
        request.assert_not_called()
        request.return_value = {"collectionIds": ["existing"]}
        with self.assertRaisesRegex(backup.BackupError, "empty emulator"):
            backup.drill(fixture(), 9780)
        request.assert_called_once_with("http://127.0.0.1:9780/v1/" + backup.STAGING +
                                        ":listCollectionIds", {"pageSize": 1}, "owner")

    @unittest.skipUnless(HIDANE.exists(), "npm ci --prefix scripts/firebase enables the local drill")
    def test_roundtrip_through_disposable_emulator(self):
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        proc = subprocess.Popen(["node", str(HIDANE), "--host", "127.0.0.1", "--port", str(port),
                                 "--project_id", "demo-desk-recovery"],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                if proc.poll() is not None:
                    self.fail("Emulator startup failed.")
                try:
                    socket.create_connection(("127.0.0.1", port), timeout=1).close()
                    break
                except OSError:
                    time.sleep(.05)
            else:
                self.fail("Timed out waiting for the emulator.")
            data = fixture()
            backup.drill(data, port)

            def local(method, body):
                return backup.request(f"http://127.0.0.1:{port}/v1/{backup.STAGING}:{method}", body, "owner")

            with patch.object(backup, "SOURCE", backup.STAGING):
                result = backup.snapshot(local, data["count"])
            self.assertEqual(result["documents"], data["documents"])
        finally:
            proc.terminate()
            proc.wait(timeout=5)
