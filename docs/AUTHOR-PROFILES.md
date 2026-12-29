# Author profiles

The author profile is a professional portfolio within Perspectives. Readers can explore Overview, Writing, Background, Work & recognition and Connect. Empty optional sections disappear from navigation. Existing `/authors/<handle>/` addresses and article credits remain stable when an author changes their name or affiliation.

## Create or update a profile

Sign in with Google and choose **My profile → Edit profile**. Existing **Complete your profile**, **Edit profile** and **Change profile picture** links open the same editor.

The editor has seven sections. You may visit them in any order:

On a phone or tablet, choose **Menu** in Profile settings to open the slide-out navigation. Selecting a section closes the drawer and focuses the section heading. Use the close button, tap outside or press Escape to dismiss it without changing the draft. On desktop, use **Collapse sidebar** or **Expand sidebar** to choose full labels or a compact icon rail. The desktop preference is remembered on that browser; the mobile drawer starts closed.

When an administrator edits an author, the existing dashboard navigation becomes the profile section menu. **Back to Authors** returns to the directory. Authors can use **Back to writing desk** to return to their tools. Section navigation keeps the current form and its values; leaving the editor still checks unsaved changes.

1. **The basics:** public name, headline, portrait and a short introduction.
2. **About you:** professional introduction, preferred byline, subjects, methods, skills, languages and disclosures.
3. **Background:** education, experience and the original free-text background fields, when present.
4. **Work & writing:** publications, projects, teaching, talks, media and selected writing.
5. **Recognition:** qualifications, awards, grants, fellowships, memberships and service.
6. **Links & contact:** professional links, collaboration interests and chosen contact details.
7. **Review:** preview the public information and confirm it is intended for publication before submitting it for editorial review.

Only the basic application fields are required. Optional professional sections are not a completion requirement. Use **Add** to create an entry, edit its fields, choose whether to show it publicly and move or remove it as needed. Dates can use years or short human-readable ranges; authors do not need to invent precise dates.

The editor preserves the original education, experience and interests text. Adding structured records does not silently rewrite or delete an older biography. A draft may be incomplete. Existing approved profiles without a portrait continue to render with initials; a new application must include a valid portrait before submission.

Use **Save draft** before changing devices and wait for a successful save. A failed save does not mean that the account has the latest text. Download a readable copy if the service reports a conflict or an interrupted save. The same profile submission and revision guard are used on every editing section.

## Public information

Name, headline and biography form the public introduction. Other optional fields and entries have public visibility controls. Contact addresses are private by default and require an explicit choice to show them. Account email, login identifiers, reviewer feedback and session settings never become profile fields automatically.

The public profile displays only approved information. An author's private draft and currently published profile are separate. Publishing an update does not expose hidden entries through other author pages, page metadata or the author directory.

Approved public information is committed to a public Git repository. Removing it from the current page does not erase earlier repository history. Publish only details intended for public distribution. Professional links and external publication claims are supplied by the author; contributor approval does not verify every credential.

Perspectives articles are linked automatically through the existing author handle. Featured article selections must match that author's published writing to appear. External publications remain a separate list. Article totals count public work; drafts and pending submissions are excluded.

## Editorial review

Authors save a private draft or submit a fixed snapshot for review. Another editor reviews a submission, requests changes, declines it with feedback or approves it for publishing. The existing public profile remains visible while changes are reviewed. An approval queues publication; it is not a claim that the deployment has finished.

The reviewer can inspect the expanded fields and compare the submitted profile with the approved version. Administrators editing another author's profile retain the same public handle and expected Git revision checks. Self-review, role restrictions and suspension rules remain in force.

Removing an author also removes that author's generated profile pages. Existing article attribution follows the administrator's explicit retain-or-remove choice. Suspension alone does not erase public articles.

## Activate on an existing installation

Deploy the reviewed website and publisher changes together. The expanded optional `details` map requires the updated Firestore rules; older rules will reject it.

1. Back up the current published rules in the dedicated Firebase project.
2. As the owner, open **Editorial dashboard → Settings → Account security → Check Firestore rules**.
3. Choose **Copy owner rules**. Review the personalized rules and publish them in the existing default database. Do not publish the raw template containing `REVIEWER_UID`.
4. Refresh Account security. The expanded author profile capability should be detected. Compare the full published rules with the tested template.
5. Try a private profile draft using a separate author account. Submit an intended change and review it using an independent editor account. Confirm the publishing queue and deployed profile pages.

Existing records do not require a bulk rewrite. The validator reads the original fields and the optional version 2 details. The publisher writes a filtered public projection, while the private draft retains visibility settings and hidden information. No live database rule changes are performed by the website build.

## Development checks

Run the profile, account, publisher and Firestore suites before release, and build both portfolio and standalone Perspectives outputs:

```sh
node --test scripts/check-account.mjs scripts/check-contributors.mjs scripts/check-author-profiles.mjs scripts/check-author-public.mjs scripts/check-author-management.mjs scripts/publisher/*.test.mjs
npm ci --prefix scripts/firebase
npm test --prefix scripts/firebase
python3 -B scripts/perspectives/check.py
python3 -B scripts/perspectives/check-authors.py
```

The browser runners use Playwright and a local Chromium installation. Run `node --test scripts/check-settings-navigation.mjs` to check mobile drawers, desktop collapse, focus, role-specific dashboard navigation and the shared author editor. Run `node scripts/check-profile-editor.mjs`; set `PLAYWRIGHT_MODULE` to the installed module entry path and `CHROMIUM_PATH` to an existing compatible executable when they are outside the default resolution paths. Browser checks cover a minimal legacy profile, a detailed profile, a narrow mobile viewport, repeated entries, visibility, failed saves and pending saves. Public rendering tests cover every profile page, independently linked writing, search metadata and export. `AUTHOR_PROFILE_CHECK_DIR` can preserve the rendered public fixture for further inspection.

Tests use local or simulated services and must not send real publication requests or editorial emails. See [CONTRIBUTORS.md](CONTRIBUTORS.md), [ADMIN.md](ADMIN.md) and [PERSPECTIVES.md](PERSPECTIVES.md) for the existing commands and deployment setup.
