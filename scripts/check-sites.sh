#!/usr/bin/env bash
# Run from the repository root with Ruby, Node and browser dependencies installed.
set -euo pipefail
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
export PYTHONDONTWRITEBYTECODE=1
bundle exec jekyll build --destination "$out/portfolio"
bundle exec jekyll build --config _config.yml,scripts/perspectives/standalone.yml --destination "$out/raw"
python3 scripts/perspectives/export.py "$out/raw" "$out/public"
npm test --prefix scripts/firebase
python3 -m unittest discover -s scripts/backup
python3 -m unittest discover -s scripts/listener
node --test scripts/daily/check-daily.mjs
python3 scripts/daily/check-setup.py
node --test scripts/check-{reading-sync,settings-navigation,profile-editor,account,author-management,author-profiles,author-public,backup-timer,contributors,library,writing-rendering,writing,analytics,portfolio-runtime}.mjs scripts/publisher/*.test.mjs scripts/contact/*.test.mjs
node scripts/check-authoring.cjs
python3 scripts/perspectives/check.py
python3 scripts/perspectives/check-filters.py
python3 scripts/perspectives/check-archive-load.py
export AUTHOR_PROFILE_CHECK_DIR="$out/authors"
python3 scripts/perspectives/check-authors.py
node scripts/check-author-public-browser.mjs
python3 scripts/check-ux.py "$out/portfolio"
python3 scripts/check-session.py "$out/public" "$out/portfolio"
python3 scripts/check-performance.py "$out/portfolio" "$out/public" --runs 1
