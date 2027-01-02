# Making Settings easier for first-time users

## 1. Audit the released experience

Baseline `7c72fef`. The screenshots and measurements use the built pages with simulated accounts in Chromium. No real account, draft or publication was changed. These are observations of the interface. A human usability study would be needed to measure how quickly different people learn it.

| Journey | Finding | Priority |
| --- | --- | --- |
| First sign-in | The new applicant’s avatar menu offers My profile, My application and Sign out. There is no personal Settings destination. A security link takes them away from the site. | High |
| Shared device | Remember me sits below unrelated cards. At 390 × 844 its checkbox starts at 764px for an applicant, 1,114px for an author and 1,637px for the owner. The default owner view at 1366 × 844 also puts it below the fold. | High |
| Public profile | A writer starts at The basics with no clear indication that there are seven sections. Optional records can look mandatory. A user can reach the submission action without knowing which required details are missing. | High |
| Publication changes | The owner sees a generic Settings label. The page combines Library, submissions, article domains, account security, delivery and repository tools. Unsubmitted edits can disappear on navigation. A status below the panels can be outside the viewport. | High |
| Reading | Dark mode and saved reading live away from account controls. A new reader has to work out which choices apply on this device. | Medium |
| Navigation | The avatar is already the common entry point. The desktop rail, mobile drawer, gestures and keyboard dismissal should remain familiar. | Preserve |

## 2. Design around the task

1. Put **Account settings** in every signed-in menu and near the name on My profile. Make settings available even when the draft list has not loaded. Keep sign-in duration, reading appearance, privacy and help together.
2. Explain what readers see. Allow a short path through required author details and review. Keep all optional background, work, recognition and contact sections accessible.
3. Distinguish **Publication settings** for editors. Explain which changes affect contributors, keep separate actions and feedback for each group, and keep advanced tools available for owners.
4. Preserve existing bookmarks, role checks, forms, mobile gestures and the single avatar menu. Use meaningful text labels, keyboard focus, clear selection and large tap targets.
5. Rebuild, review rendered screens, test common mistakes and repeat after each correction. Keep user testing as a separate follow-up.

## 3. What changed and how to verify it

| Task | Where to start | Expected result |
| --- | --- | --- |
| Use a shared device | Photo menu → Account settings or `/profile/#settings` | The sign-in switch is visible without scrolling. Turn it off to keep sign-in in the current tab. Failed changes restore the original value and explain how to try again. |
| Read in dark mode | Account settings → Reading appearance | Public Perspectives pages in this browser use the selection. An open reading tab updates too. The private desk stays light. The portfolio has its own appearance preference. |
| Apply to write | Photo menu → Author application | Complete Basics and About, then open Review. Follow a missing-detail link, preview the profile and save a private draft. Four optional sections remain available. |
| Manage a publication | Photo menu → Publication settings or `/admin/#settings` | Editors can undo unsaved changes, cancel navigation and retry a failed save. Submission switches apply when saved. Subject changes show a pending state until published. |
| Open advanced tools | Owner → Publication settings → Advanced publication settings | Existing `/admin/?security#settings` bookmarks open and focus the correct section. Other editors see only their permitted tools. |

## 4. Results of the review loop

At 390 × 844 the sign-in switch starts at 334px in Account settings for each of the three sample roles. The same control starts at 314px at 1366 × 844. The page loads directly without fetching the profile’s lists of drafts or review counts. The results measure element positions in the tested layouts. Names, text size and translations can change these positions.

The first redesign still repeated instructions above the author form and used an arrow glyph that some fonts could not display. Shorter step labels and a more compact picture picker brought the name input into the first mobile screen. SVG link icons now render independently of fonts. Keyboard checks also covered focus after failed preference changes, Back navigation and switching profile sections.

- Run the account, profile editor and settings navigation checks with `node --test scripts/check-account.mjs scripts/check-profile-editor.mjs scripts/check-settings-navigation.mjs` using the repository’s browser test setup.
- Run `python3 scripts/check-session.py <exported-perspectives> <built-portfolio>` for signed-out, applicant, author, administrator and owner journeys. The local Firebase fixtures exercise save failures, retries, undo, blocked navigation during saves, cross-tab preferences and legacy links.
- Check the portfolio layouts with `python3 scripts/check-ux.py <built-portfolio>` and repeat with `--browser webkit`. The new personal and publication flows were also exercised in WebKit.
- Automated axe checks on 15 rendered views returned no violations in the selected WCAG A and AA rules. These sampled the sign-in screen, account menus, personal preferences, author editor and owner settings. A screen-reader review and a first-time user study remain useful follow-ups.
