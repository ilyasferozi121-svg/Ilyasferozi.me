# Portfolio and Perspectives UX review

## Plan and completed tasks

Start with the paths people use to find content, write, sign in and get in touch. Reproduce each issue in a built site, make a small change, review the same viewport again and add a regression check for interactions that can break silently.

### 1. Remove barriers to completing a task

- [x] Keep the desktop account menu aligned with the profile picture when it collapses. Check that the writing surface stays in place.
- [x] Keep sign-in visible at 320 × 568, wrap long public names and explain the shared-device setting.
- [x] Keep author filters inside the Writing panel at tablet widths. Show the selected tab on narrow screens without moving the page. After paging, focus the first new article.
- [x] Put the contact form before alternate channels in reading and keyboard order. Explain expired verification beside the retry control, preserve the message on failure and keep the submission ID on an unchanged retry.
- [x] Keep profile visibility controls readable in both editing contexts. Distinguish contributing authors’ review requests from administrator publication actions.

### 2. Reduce scrolling and improve navigation

- [x] Give the portfolio menu a visible label, icons, a current-page indicator and a scrollable list on short screens. Check outside taps, keyboard dismissal and focus return.
- [x] Offer six expandable summaries up to 900px wide. Keep links to the full pages visible, retain writing and contact actions and show full previews on desktop, in print and without JavaScript.
- [x] Match section numbers across pages, label links by destination, split the biography into paragraphs and move Training and Skills shortcuts above repeated introductory content.
- [x] Make the writing toolbar easier to use on phones and keep Outline and Insert on one line on desktop. Give empty writing lists a next step.

### 3. Recheck at boundaries

- [x] Check enlarged text at 125% and 150%. The first pass exposed overflowing navigation, so the menu now responds to the available row width and text size.
- [x] Reproduce outside taps in WebKit. WebKit left the menu open when the backdrop relied on a document-level click handler. Bind dismissal directly to the backdrop and return focus to the menu button.
- [x] Check contrast and keyboard focus. Darken the Training group numbers and keep focus rings visible inside scrolling controls.
- [x] Retest the compact verification widget with a delayed render. Reserve its space so the Send button stays in place.

## Results

Measurements use the local Jekyll builds in Chromium with a 390px viewport width and default text size. The baseline is commit `d952fbb`. The homepage height can change as new articles are published.

| Measurement | Before | After |
| --- | ---: | ---: |
| Homepage height with default sections | 12,284px | 5,479px |
| Distance from the top to the first contact field | 1,360px | 512px |

![Phone views of the portfolio introduction, labeled navigation and first contact fields](ux/mobile.webp)

The two desktop views below use a simulated account with administrator and author permissions. Both states use the same right edge.

![Expanded and minimized profile menus on a desktop profile page](ux/account.webp)

## Repeat the checks

Run from the repository root with the bundle installed, Chromium, Python Playwright and Node Playwright. The WebKit pass needs the matching browser installed by Python Playwright and its system libraries. Use a fresh output directory for each build.

```sh
set -e
out=$(mktemp -d)
bundle exec jekyll build --destination "$out/portfolio"
bundle exec jekyll build --config _config.yml,scripts/perspectives/standalone.yml --destination "$out/site"
python3 -B scripts/perspectives/export.py "$out/site" "$out/public"
python3 -B scripts/check-ux.py "$out/portfolio"
python3 -B scripts/check-ux.py "$out/portfolio" --browser webkit
python3 -B scripts/check-session.py "$out/public" "$out/portfolio"
node --test scripts/check-settings-navigation.mjs scripts/check-portfolio-runtime.mjs
export AUTHOR_PROFILE_CHECK_DIR="$out/authors"
python3 -B scripts/perspectives/check-authors.py
node scripts/check-author-public-browser.mjs
python3 -B scripts/check-performance.py "$out/portfolio" "$out/public" --runs 2
```

The portfolio checks passed in Chromium and WebKit at ten widths from 320px to 1440px. A separate WebKit check verified that the mobile account menu closes and reopens. At 1440px the desktop panel collapsed from 380px to 68px and stayed aligned with the avatar.

The author fixture covers nine widths, including 801px and 900px where a filter can overlap an adjacent column without widening the page. The session suite uses simulated users and exercises the writing desk, menus, draft recovery and sign-out.

A separate axe-core 4.10.3 scan covered ten portfolio routes and eight public Perspectives routes at 390px and 1440px. It reported no remaining violations for the automated WCAG A and AA rules tested. The scan used Chromium emulation. Firefox could not start a test page in the cloud environment. Physical devices, screen readers, live sign-in and email delivery remain outside the test coverage.
