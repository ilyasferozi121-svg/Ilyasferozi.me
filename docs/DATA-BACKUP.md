# Private database backups

For automatic encrypted copies without an always-on computer, follow [Daily backups in Google Drive](DAILY-BACKUP.md). The instructions below cover the private Linux alternative.

The owner can schedule daily encrypted copies on a private Linux computer. A snapshot reads the dedicated default Firestore database for `my-website-86ff5` at one server timestamp. It preserves the typed fields and document paths for desk accounts, profiles, submissions, events, jobs, mail, system and check records. Collection group queries also capture library chunks, preferences, submission media and job parts. The [publishing timer](BACKUP-TIMER.md) has a different purpose. It requests delayed workflow runs.

Google sign-in identities, IAM grants, rules, indexes, Git history and drafts saved only in a browser are outside this archive. Keep a separate repository copy, the deployed rules and [local draft exports](WRITING.md) as well.

## First run

1. Use an owner-controlled Linux computer with Python 3.10+, GnuPG 2.2+, Google Cloud CLI and a private filesystem that supports hard links. Keep the backup location outside every repository, web root and shared folder. The tool sends no archive to GitHub.
2. Sign in locally with `gcloud auth login`. Select an identity with read access to this project, preferably one dedicated to backups with the Cloud Datastore Viewer role. Confirm the active account with `gcloud auth list`. The timer uses that account in the same Linux login. Keep all credentials off the website.
3. Use an encryption-capable OpenPGP key whose private part and passphrase you can recover independently. GnuPG users can create a personal key with `gpg --full-generate-key`. Verify the full fingerprint with `gpg --list-keys --fingerprint`. The backup machine needs only the public part. Keep the private key and recovery material offline in a safe place.
4. From the repository root run the following commands, replacing the fingerprint. Use a trusted, reviewed copy of the program.

```sh
umask 077
install -Dm700 scripts/backup/desk_backup.py "$HOME/.local/lib/desk-backup/desk_backup.py"
mkdir -p "$HOME/.config"
export DESK_RECIPIENT=YOUR_FULL_PUBLIC_KEY_FINGERPRINT
printf 'DESK_RECIPIENT=%s\n' "$DESK_RECIPIENT" > "$HOME/.config/desk-backup.env"
python3 "$HOME/.local/lib/desk-backup/desk_backup.py" save
```

The default location is `~/.local/share/ilyas-backups` with directory mode 700. Only encrypted files are written. Keep a second encrypted copy on a separate device. Each successful run keeps the newest 14 timestamped snapshots in this folder. A failed fetch, empty export or failed encryption leaves previous archives in place.

This method uses ordinary Firestore reads and local disk. It requires no paid backup service. Check [Firebase usage](https://firebase.google.com/docs/firestore/quotas) before enabling the timer. Each run reads every stored document, plus a timestamp probe, empty queries and pagination overhead. The default limit is 5,000 documents with at most one extra document to detect overflow and a 64 MiB safety bound on the returned document data. The rest of the site also consumes quota. A large or busy project could run out of free reads. Choose a lower cap with `save --max-documents 1000`, a different retention count with `--keep`, or a private location with `--directory`. A cap failure stops the backup instead of retaining a partial file.

## Restore drill

Verify the first archive and repeat monthly on a trusted local computer with the private key. Replace the example filename. GnuPG may prompt for the passphrase. The first command checks decryption, format, project, paths and document count. The drill writes only to an empty disposable emulator on loopback, then reads every restored field back and compares it with the snapshot. Use a private single-user machine. Never port-forward this emulator.

```sh
archive="$HOME/.local/share/ilyas-backups/desk-TIMESTAMP.json.gpg"
python3 scripts/backup/desk_backup.py verify "$archive"
npm ci --prefix scripts/firebase
node scripts/firebase/node_modules/hidane/bin/hidane.js --host 127.0.0.1 --port 9780 --project_id demo-desk-recovery
```

Use a second terminal in the same checkout. Specify the archive again.

```sh
python3 scripts/backup/desk_backup.py drill "$HOME/.local/share/ilyas-backups/desk-TIMESTAMP.json.gpg" --emulator-port 9780
```

Stop the temporary emulator with Ctrl+C immediately after verification. Discard it on any interrupted run. For a real incident, first pause publishing and mail, preserve the current state and verify a known-good snapshot. Reconcile restored drafts, approvals, jobs and email records with Git history before any production repair. The tool provides a tested local recovery path only. It cannot overwrite production or replay pending work. Local synthetic tests run with `python3 -B -m unittest discover -s scripts/backup`. Installing the Firebase test package enables the actual emulator round trip.

## Schedule after a successful drill

Install the user timer. If the Cloud CLI lives elsewhere, add its full binary directory to PATH in the installed service. The timer runs at 03:15 local time and catches a missed run when the user manager starts again.

```sh
install -Dm600 scripts/backup/desk-backup.service "$HOME/.config/systemd/user/desk-backup.service"
install -Dm600 scripts/backup/desk-backup.timer "$HOME/.config/systemd/user/desk-backup.timer"
systemctl --user daemon-reload
systemctl --user enable --now desk-backup.timer
systemctl --user list-timers desk-backup.timer
journalctl --user -u desk-backup.service -n 10
```

Check the date of the newest verified copy after the first scheduled run and periodically thereafter. A powered-off machine, expired sign-in, full disk or changed encryption key can interrupt backups. Review the journal and run a fresh snapshot after fixing the cause. Reinstall the program when upgrading to a new storage schema. Stop future snapshots with `systemctl --user disable --now desk-backup.timer`.
