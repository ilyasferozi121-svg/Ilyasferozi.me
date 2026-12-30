# Portfolio and Perspectives release checklist

This release builds on the [previous UX review](UX-REVIEW.md). The boxes below distinguish changes in the code from editorial work that still needs approval.

## Portfolio

- [x] Link five research tabs to five separate headings, restore the selection on Back and preserve the old homepage anchors.
- [x] Put selected writing immediately after the introduction. Keep the signature and portrait, group academic links and shorten the background summaries.
- [x] Provide a dated, printable web CV and a tagged PDF. Group the 19 session certificates by subject, with complete print output.
- [x] Add a reading guide that distinguishes sources, questions and evidence still needed. Include a permanent link in My Writing.
- [x] Show up to two recent personal articles on Home. Match article tags to each research theme via `_data/research.yml`.
- [x] Add social preview images, sharing, reading times and a personal RSS feed.

## Perspectives

- [x] Give the first collection a specific question about ports and coastal livelihoods. Replace empty filters with an invitation to pitch.
- [x] Let visitors pitch without signing in. Explain public profile information, rights, costs, review and corrections.
- [x] Add an accuracy checklist to the profile review step. Keep empty profile sections out of search results and sitemaps.
- [x] Add editorial selections, monthly archives, search, related articles, citations, local saved articles and author following.
- [x] Offer RSS and a newsletter preview. An empty signup URL disables the email controls. The site stores no newsletter addresses.

## Shared work

- [x] Add a privacy notice and dark mode for public reading. Dark mode is optional on each domain. Private writing and administration tools keep their existing appearance.
- [x] Exercise keyboard navigation, mobile layouts, return journeys, printing, browser storage failures, form retry and both themes. Test archives with zero, one and multiple articles.

## Changing editorial settings

Edit [the publication settings](../_data/perspectives.yml) in the portfolio repository. The Perspectives export uses the same settings.

| Setting | What to enter |
| --- | --- |
| `newsletter_signup_url` | The public HTTPS signup page from the newsletter provider. The link opens that page. Leave it empty to keep the preview. |
| `contributor_brief` | Editable formats, word count, languages, response target and fee policy. Defaults are English, 800–1,500 words and a first response target of 14 days. There is no fee to submit, publish or read. |
| `featured_article` | A published contributor article path such as `/blogs/example/`. Leave blank to feature the newest public contribution. |
| `editor_selections` | A YAML list of contributor paths. Up to three distinct public articles appear in addition to the lead. |

The reading list stays in the current browser. Following an author adds their public writing to the Following view. It sends no email.

For CV changes, edit [the web CV](../cv.html) and update its revision date. Run `bundle exec jekyll build`, then `node scripts/build-cv.mjs _site` with Playwright and Chromium installed. Build again to include the new PDF. Run `node scripts/check-academic-pages.mjs _site` and check both pages in print.

## Owner and author decisions

- [ ] Ask the contributor to confirm a biography that fits their public headline, and review their preferred photo, links and public fields together before updating the profile.
- [ ] Confirm the grading scale before adding it. Supply a public Skillroid sample or a verified outcome with its period and source.
- [ ] Review the proposed commentaries, check current local reporting and decide the argument, byline and publication date. Use the owner desk for personal writing.
- [ ] Invite two or three writers to address the same question independently. Publish only approved contributions with permission.
- [ ] Add the newsletter signup URL when ready. Confirm the default editorial wording and response target before release.

## Release and reader checks

- [ ] After merging, verify both domains, their separate feeds and sitemaps, the shared-link image and the public CV download. Test the configured newsletter link without submitting anyone’s address.
- [ ] Ask five readers to find a sample, navigate to Balochistan and explain how to pitch. For each task record time, completion and where they paused. Aim for four out of five people completing each task independently within 30 seconds. Treat this as a target until readers have tried it.
