"""Optional owner-side wake-ups. GitHub Actions remains the only publisher."""
import argparse
import logging
import os
import queue
import subprocess
import sys
import time

PROJECT = 'my-website-86ff5'
PUBLISH = 'ilyasferozi121-svg/Ilyasferozi.me'
DEPLOY = 'ilyasferozi121-svg/Perspectives'
COOLDOWN = 60
BATCH_DELAY = 8


class Wakeups:
    """Coalesce a burst of approvals without losing events during cooldown."""

    def __init__(self):
        self.current = {}
        self.pending = {}
        self.last = {}

    def observe(self, states, now):
        for key, action in states.items():
            if action and action != self.current.get(key):
                self.pending.setdefault(action, max(now + BATCH_DELAY, self.last.get(action, -COOLDOWN) + COOLDOWN))
        self.current = states
        # A scheduled run can take the job before our dispatch becomes due.
        for action in set(self.pending) - set(states.values()):
            del self.pending[action]

    def due(self, now):
        for action, deadline in list(self.pending.items()):
            if now >= deadline:
                del self.pending[action]
                self.last[action] = now
                yield action


def actions(documents):
    result = {}
    for doc in documents:
        data = doc.to_dict()
        if data.get('state') == 'queued':
            result[doc.id] = PUBLISH
        elif (data.get('state') == 'committed' and data.get('target') != 'portfolio'
              and data.get('kind') != 'picture'):
            result[doc.id] = DEPLOY
    return result


def dispatch(repo):
    if repo not in (PUBLISH, DEPLOY):
        raise ValueError('Unexpected workflow target')
    # Use the owner's existing GitHub CLI login. Never forward Firestore data.
    subprocess.run(['gh', 'workflow', 'run', 'publish.yml', '--ref', 'main', '--repo', 'github.com/' + repo],
                   env={**os.environ, 'GH_PROMPT_DISABLED': '1'}, stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=30)


def listen(enabled):
    from google.cloud import firestore
    from google.cloud.firestore_v1.base_query import FieldFilter

    if os.environ.get('FIRESTORE_EMULATOR_HOST') and enabled:
        raise ValueError('Dispatch disabled in emulator mode')
    # No query results, names, IDs, credentials or response bodies in logs.
    logging.disable(logging.CRITICAL)
    client = firestore.Client(project=PROJECT)
    events = queue.SimpleQueue()
    watcher = client.collection('deskJobs').where(
        filter=FieldFilter('state', 'in', ['queued', 'committed'])).limit(100).on_snapshot(
        lambda docs, changes, at: events.put(actions(docs)))
    state = Wakeups()
    print('Watching the editorial queue.' if enabled else 'Dry run. No workflow requests will be sent.', flush=True)
    try:
        while watcher.is_active:
            try:
                state.observe(events.get(timeout=1), time.monotonic())
            except queue.Empty:
                pass
            for action in state.due(time.monotonic()):
                if enabled:
                    try:
                        dispatch(action)
                    except (OSError, subprocess.SubprocessError):
                        print('Workflow unavailable. Scheduled checks remain active.', file=sys.stderr, flush=True)
                        continue
                print(('Requested ' if enabled else 'Would request ') + action, flush=True)
        raise RuntimeError('Listener stopped')
    finally:
        watcher.unsubscribe()
        client.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dispatch', action='store_true', help='Allow the two fixed GitHub workflow requests')
    try:
        listen(parser.parse_args().dispatch)
    except KeyboardInterrupt:
        pass
    except Exception:
        sys.exit('Listener unavailable. Check the local installation, Google login and database access. Scheduled checks remain active.')
