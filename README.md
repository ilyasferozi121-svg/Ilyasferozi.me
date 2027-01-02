# Mohammad Ilyas — Academic Portfolio

The portfolio at **https://ilyasferozi.me** uses GitHub Pages and Jekyll. Each navigation item has its own page. Shared layouts, styles, and navigation keep the design consistent, including the labeled mobile menu and compact footer. Interactive research themes, portfolio filters, scroll reveals, and subtle hover effects add motion without changing the content. Visitors who prefer reduced motion receive a still experience. The homepage profile uses the original supplied headshot without image regeneration or color changes.

## Pages

- `/` — home, with research themes, section summaries and links to the full pages
- `/about/`, `/research/`, `/education/`, `/experience/`, `/training/`, `/skills/`
- `/research/reading-guide/` — a guide to reading primary sources, starting with Gwadar
- `/cv/` — academic CV and [downloadable PDF](assets/mohammad-ilyas-cv.pdf)
- `/privacy/` — information about both sites
- `/blogs/` — My Writing, the owner’s articles and reading guide
- `/feed.xml` — a separate RSS feed on each domain
- `/reading-list/` on Perspectives — browser-local saved articles and followed authors with an optional account merge
- `/perspectives/` — [Perspectives, independent authors and subdomain setup](docs/PERSPECTIVES.md)
- `/authors/` — author directory and individual public homepages
- `/profile/` — shared Google sign-in and private tools for the current user
- `/admin/` — Google editorial dashboard and [owner activation guide](docs/ADMIN.md)
- `/contribute/` — Google contributor desk and submission review
- `/recover/` — opens Google drafts on Perspectives for older bookmarks
- `/recover/library/` — local export of administrator backups with a valid Google session
- `/write/` — administrator sign-in, article editor, reading preview, and authenticated publishing
- `/contact/` — Resend enquiry form and LinkedIn

## Homepage section navigation

The introduction links directly to the newest personal article or reading guide and the academic CV. Research links and tag matches come from `_data/research.yml`. Academic links share one keyboard-accessible menu. The filterable background rows in `_data/background.yml` open the full pages. See the [release checklist and editor settings](docs/IMPROVEMENT-PLAN.md).

The homepage includes a desktop dot rail linking nine sections, from Overview to Contact. Its markup is in `_includes/dot-rail.html`, section labels are in `_data/home_sections.yml`, and its styles and IntersectionObserver behavior are in `assets/css/dot-rail.css` and `assets/js/dot-rail.js`. Hover or focus a dot to read its label; the current section is marked with `aria-current`. The rail is hidden at widths up to 1024px, heights up to 500px and when printing. Reduced-motion preferences disable its animations and smooth scrolling.

The `sec-01`–`sec-09` anchors match the rail, while existing homepage anchors such as `#about` and `#research` remain available. Selecting a filtered-out section restores the full portfolio before navigating to it.

The homepage shows research profiles. The Contact page lists the full set of writing, research and social links. Update `_data/social_profiles.yml` to manage these links. The file `_includes/social-profiles.html` provides the shared markup. The public ORCID profile URL is used for visitor access.

The transparent portrait favicon is available at `/favicon.ico` and `/favicon.png`, with matching head tags on portfolio pages. These reuse the existing portrait assets unchanged. Search engines refresh their cached search-result icons independently of website deployments.

## Authors and editorial review

Authors [publish on Perspectives](https://perspectives.ilyasferozi.me/publish/) under their own names and retain all rights to their original writing. The repository’s MIT software license does not cover the articles they publish.

Open **Perspectives** from the portfolio and choose **Sign in** to open [My profile](https://perspectives.ilyasferozi.me/profile/). The portfolio stays public even when you are signed in. Existing account bookmarks redirect to the [Perspectives subdomain](docs/PERSPECTIVES.md). The profile page is the single Google sign-in screen. Bookmarks for private tools return you to an allowed destination after sign-in. The account menu uses the approved site picture, then the Google picture or initials. New sign-ins remember this browser by default. On a shared device, uncheck **Remember me on this device** to limit sign-in to the current tab. Use your photo menu or **My profile** to open [Account settings](https://perspectives.ilyasferozi.me/profile/#settings) for device preferences, reading appearance and privacy. Editors manage submissions and article subjects in **Publication settings**. See the [settings review and checks](docs/SETTINGS-UX.md). Choose **Sign out** from the photo menu when finished.

New users can apply to write. Approved contributors can edit their profile, save drafts, check feedback and submit articles. Administrators also get the editorial dashboard and publishing tools. Only the owner can appoint administrators or change personal portfolio articles. Administrators submit their own articles and profile changes for another editor to review. Each approved author has a homepage at `/authors/<handle>/`.

See [Perspectives email](docs/EMAIL.md) to enable welcome messages, submission receipts, editorial feedback and publication links through Resend.

Start with [Reliability and activation](docs/RELIABILITY.md) for the database backup, publishing listener and deployment checklist.

Set up [daily encrypted backups](docs/DAILY-BACKUP.md) and a separate [faster publishing timer](docs/BACKUP-TIMER.md) in private Google Apps Script projects. Use the [owner activation guide](docs/ADMIN.md) for publishing, role management, deployment and recovery. See the [contributor guide](docs/CONTRIBUTORS.md) for Google sign-in, applications and reviews.

Build the portfolio and [export Perspectives](docs/PERSPECTIVES.md#operations-and-verification) locally. Use Python Playwright and Chromium to run `python3 scripts/check-session.py "$out/public" _site` against both builds. It checks mobile and desktop navigation, session restoration, bookmark redirects and draft recovery using simulated accounts.

## Full-screen article editor

The [owner desk](docs/WRITING.md#write-in-full-screen) and [contributor desk](docs/CONTRIBUTORS.md#write-in-full-screen) share a **Full-screen editor** with a live outline, block controls, find and replace, sources, tables, images, Markdown and preview. Desktop has two toolbars and collapsible panels. On phones, choose **Format**, **Insert**, **Sources**, **Outline** or **Article** at the bottom. Save, review and publication permissions stay with each desk.

The visual editor uses ProseMirror and the guest renderer uses markdown-it. GitHub Pages serves the compiled modules and dependency licenses from `assets/js/writing/`. To update them after editing `scripts/writing/`, run `npm ci --prefix scripts/writing` and `npm run build --prefix scripts/writing`. Commit the generated files with the source. Run `node --test scripts/check-writing.mjs` to verify the deployed modules, formatted publication and Markdown fallback.

## Administrator writing desk

Open [Administration](https://perspectives.ilyasferozi.me/admin/) with the existing Google reviewer account. The [writing desk](https://perspectives.ilyasferozi.me/write/) supports full-screen editing, cloud sync, revision snapshots and Markdown backups. After activation, GitHub Actions publishes approved work through a repository-scoped GitHub App. Sign-in uses Google for owners, administrators and authors. The website never needs a GitHub token for sign-in or publication.

Blog cards on Blogs, the homepage, and related reading share `_includes/post-thumbnail.html`: cover image first, then the first body image, then a decorative placeholder. Responsive cover/body image attributes are reused, and a small self-hosted script reveals the placeholder when an image request fails.

The writing tools include formatting shortcuts, tables, footnotes, references, an internal-link picker, captions/credits, image optimization and responsive sizes, covers, live reading and search previews, SEO fields, and publishing checks. **Upload & insert** immediately creates public files in `source-assets/blog/`; the article remains a draft until published. Animated images are preserved. The public article layout adds a contents list, related articles, and a linked author. Posts automatically receive cover-based social metadata, `BlogPosting` structured data, and sitemap entries. Modification dates reflect actual article saves rather than site rebuilds.

See [the writing guide](docs/WRITING.md) for Google sign-in, drafts, publishing and direct Markdown authoring. The `_drafts/first-post.md` template remains unpublished.

Run `node scripts/check-authoring.cjs` for the dependency-free authoring-helper regression checks. Authentication, upload, and publishing browser tests must mock GitHub mutations; do not create test posts or images in the live repository.

## Loading performance

Both homepages use responsive images. Jekyll combines shared and homepage styles, and portfolio tracking yields to rendering. The sign-in page restores Firebase Auth independently of the database and writing tools.

See the [performance plan, measurements and test commands](docs/PERFORMANCE.md) for the portfolio, Perspectives and sign-in page. The [November Lighthouse results](docs/performance-results-2026-11-19.json) use a different test setup.

## Edit and publish

Edit page content in the root HTML files, the shared header/footer in `_layouts/default.html`, navigation in `_data/navigation.yml`, and shared design in `assets/css/site.css`. The contact details, portrait, and 22 certificates remain in their existing locations.

Committing to `main` triggers the repository’s existing **pages build and deployment** workflow. Keep its current GitHub Pages configuration and the `CNAME` for `ilyasferozi.me`. The separate Perspectives repository uses its own [publication workflow](docs/PERSPECTIVES.md).

## Contact form

The contact page uses a Cloudflare Worker, Turnstile and Resend. The recipient and credentials stay in Worker secrets. See [setup and verification](docs/CONTACT.md) before deploying.

## Local preview

With Ruby and Bundler installed:

```sh
bundle install
bundle exec jekyll serve
```

Open `http://localhost:4000`. A plain file server over the repository source does not render Jekyll layouts; serve the built `_site/` directory instead.

## Contact

- Contact form: https://ilyasferozi.me/contact/
- LinkedIn: https://www.linkedin.com/in/muhammad-ilyas-930830370
- GitHub: https://github.com/ilyasferozi121-svg
