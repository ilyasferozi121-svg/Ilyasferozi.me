# Wake the publisher when work arrives

This optional service listens on a private computer you control. It uses a read-only Firestore subscription and requests the existing GitHub Actions workflows. The ten-minute schedules still run if this computer sleeps or goes offline. No web server, incoming connection, cloud function or new hosting subscription is required.

| Event | Request |
| --- | --- |
| One or more jobs enter the queue | Run Editorial publishing on the portfolio repository |
| A job for Perspectives reaches the committed state | Run Publish Perspectives on the publication repository |
| A portfolio-only commit or picture finishes | GitHub Pages already handles the portfolio push |
| A workflow request fails | Record a local warning. Scheduled runs still collect work. |

The listener groups events for eight seconds, allows one request per repository per minute and drops a pending request if scheduled processing already took the work. It reads up to 100 matching jobs at once. An initial connection sees existing work. New results and reconnects can consume Firestore read quota. The workflow receives a fixed repository, workflow name and branch. Draft text and author identities stay out of the workflow request and listener logs. Publication approval, revision checks, duplicate handling and deployment confirmation stay with the existing publisher.

## Setup on a private computer

Use Python 3.10 or newer with venv, the Google Cloud CLI and GitHub CLI. The account running this listener needs read access to the dedicated Firestore database and permission to run the two GitHub workflows. Use a dedicated read-only Google identity where possible. Keep the CLI sessions private.

1. Run `gcloud auth application-default login` locally using the Google identity. This is separate from the CLI login used by the backup script. Keep the existing project's billing settings unchanged.
2. Use `gh auth login --hostname github.com` locally. Confirm `gh workflow view publish.yml --repo ilyasferozi121-svg/Ilyasferozi.me` and `gh workflow view publish.yml --repo ilyasferozi121-svg/Perspectives` both show the expected workflows. Confirm with the repository owner that this login can run them.
3. From a reviewed checkout, install the listener under your home directory and start it in preview mode.

```sh
base="$HOME/.local/lib/desk-listener"
install -Dm700 scripts/listener/watch_publication.py "$base/watch_publication.py"
python3 -m venv "$base/venv"
"$base/venv/bin/python" -m pip install google-cloud-firestore==2.34.3
"$base/venv/bin/python" "$base/watch_publication.py"
```

Preview mode reads the queue and reports which requests it would send. It sends none. Check that the message appears for a normal editorial operation, then stop with Ctrl+C. The listener never creates a job.

4. When ready to request real runs, use the same command with `--dispatch`. For Linux with systemd, install the following user service instead. Its PATH must contain the GitHub CLI. The service restarts after failures with a retry limit.

```sh
install -Dm600 scripts/listener/desk-listener.service "$HOME/.config/systemd/user/desk-listener.service"
systemctl --user daemon-reload
systemctl --user enable --now desk-listener.service
journalctl --user -u desk-listener.service -n 20
```

Use `systemctl --user disable --now desk-listener.service` to stop the service. A user service ordinarily runs only while the user manager is active. If Google or GitHub sign-in expires, sign in again locally, reset the failed service and restart it. You can keep the [backup timer](BACKUP-TIMER.md) for delayed schedules. Check the publishing queue for actual deployment status.
