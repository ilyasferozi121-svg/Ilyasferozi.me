# Mohammad Ilyas — Academic Portfolio

The portfolio at **https://ilyasferozi.me** uses GitHub Pages and Jekyll. Each navigation item has its own page. Shared layouts, styles, and navigation keep the design consistent, including the mobile three-dot menu and compact footer. Interactive research themes, portfolio filters, scroll reveals, and subtle hover effects add motion without changing the content. Visitors who prefer reduced motion receive a still experience. The homepage profile uses the original supplied headshot without image regeneration or color changes.

## Pages

- `/` — home, with separate bordered section cards and More links
- `/about/`, `/research/`, `/education/`, `/experience/`, `/training/`, `/skills/`
- `/blogs/` — My Writing, the owner’s personal articles
- `/perspectives/` — [Perspectives, independent authors and subdomain setup](docs/PERSPECTIVES.md)
- `/authors/` — author directory and individual public homepages
- `/profile/` — shared Google sign-in and private tools for the current user
- `/admin/` — Google editorial dashboard and [owner activation guide](docs/ADMIN.md)
- `/contribute/` — Google contributor desk and submission review
- `/recover/` — opens Google drafts on Perspectives for older bookmarks
- `/recover/library/` — local export of administrator backups with a valid Google session
- `/write/` — administrator sign-in, article editor, reading preview, and authenticated publishing
- `/contact/` — Web3Forms enquiry form and LinkedIn

## Homepage section navigation

The homepage includes a desktop dot rail linking nine sections, from Overview to Contact. Its markup is in `_includes/dot-rail.html`, section labels are in `_data/home_sections.yml`, and its styles and IntersectionObserver behavior are in `assets/css/dot-rail.css` and `assets/js/dot-rail.js`. Hover or focus a dot to read its label; the current section is marked with `aria-current`. The rail is hidden at viewport widths of 1024px and below and when printing. Reduced-motion preferences disable its animations and smooth scrolling.

The `sec-01`–`sec-09` anchors match the rail, while existing homepage anchors such as `#about` and `#research` remain available. Selecting a filtered-out section restores the full portfolio before navigating to it.

The Contact page and homepage Contact section include a compact directory of writing, research, and social profiles. Update `_data/social_profiles.yml` to manage these links; `_includes/social-profiles.html` provides the shared markup. The public ORCID profile URL is used for visitor access.

The transparent portrait favicon is available at `/favicon.ico` and `/favicon.png`, with matching head tags on portfolio pages. These reuse the existing portrait assets unchanged. Search engines refresh their cached search-result icons independently of website deployments.

## Authors and editorial review

Authors [publish on Perspectives](https://perspectives.ilyasferozi.me/publish/) under their own names and retain all rights to their original writing. The repository’s MIT software license does not cover the articles they publish.

Open **Perspectives** from the portfolio and choose **Sign in** to open [My profile](https://perspectives.ilyasferozi.me/profile/). The portfolio stays public even when you are signed in. Existing account bookmarks redirect to the [Perspectives subdomain](docs/PERSPECTIVES.md). The profile page is the single Google sign-in screen. Bookmarks for private tools return you to an allowed destination after sign-in. The account menu uses the approved site picture, then the Google picture or initials. New sign-ins remember this browser by default. On a shared device, uncheck **Remember me on this device** to limit sign-in to the current tab. You can change this setting at the bottom of **My profile**. Choose **Sign out** from the photo menu when finished.

New users can apply to write. Approved contributors can edit their profile, save drafts, check feedback and submit articles. Administrators also get the editorial dashboard and publishing tools. Only the owner can appoint administrators or change personal portfolio articles. Administrators submit their own articles and profile changes for another editor to review. Each approved author has a homepage at `/authors/<handle>/`.

See [Perspectives email](docs/EMAIL.md) to enable welcome messages, submission receipts, editorial feedback and publication links through Resend.

Use the [Google Apps Script backup timer](docs/BACKUP-TIMER.md) to catch delayed publishing runs. Use the [owner activation guide](docs/ADMIN.md) for publishing, role management, deployment and recovery. See the [contributor guide](docs/CONTRIBUTORS.md) for Google sign-in, applications and reviews.

Build the portfolio and [export Perspectives](docs/PERSPECTIVES.md#operations-and-verification) locally. Use Python Playwright and Chromium to run `python3 scripts/check-session.py "$out/public" _site` against both builds. It checks mobile and desktop navigation, session restoration, bookmark redirects and draft recovery using simulated accounts.

## Full-screen article editor

Both writing desks offer **Full-screen editor** for composing and formatting articles on desktop and mobile. The main toolbar keeps common actions in reach. **More tools** holds extra formatting and a Markdown view. **Details** opens article settings. The existing draft storage, review and publication steps still apply.

The visual editor uses ProseMirror and the guest renderer uses markdown-it. GitHub Pages serves the compiled modules and dependency licenses from `assets/js/writing/`. To update them after editing `scripts/writing/`, run `npm ci --prefix scripts/writing` and `npm run build --prefix scripts/writing`. Commit the generated files with the source. Run `node --test scripts/check-writing.mjs` to verify the deployed modules, formatted publication and Markdown fallback.

## Administrator writing desk

Open [Administration](https://perspectives.ilyasferozi.me/admin/) with the existing Google reviewer account. The [writing desk](https://perspectives.ilyasferozi.me/write/) supports full-screen editing, cloud sync, revision snapshots and Markdown backups. After activation, GitHub Actions publishes approved work through a repository-scoped GitHub App. Sign-in uses Google for owners, administrators and authors. The website never needs a GitHub token for sign-in or publication.

Blog cards on Blogs, the homepage, and related reading share `_includes/post-thumbnail.html`: cover image first, then the first body image, then a decorative placeholder. Responsive cover/body image attributes are reused, and a small self-hosted script reveals the placeholder when an image request fails.

The writing tools include formatting shortcuts, tables, footnotes, references, an internal-link picker, captions/credits, image optimization and responsive sizes, covers, live reading and search previews, SEO fields, and publishing checks. **Upload & insert** immediately creates public files in `source-assets/blog/`; the article remains a draft until published. Animated images are preserved. The public article layout adds a contents list, related articles, and a linked author. Posts automatically receive cover-based social metadata, `BlogPosting` structured data, and sitemap entries. Modification dates reflect actual article saves rather than site rebuilds.

See [the writing guide](docs/WRITING.md) for Google sign-in, drafts, publishing and direct Markdown authoring. The `_drafts/first-post.md` template remains unpublished.

Run `node scripts/check-authoring.cjs` for the dependency-free authoring-helper regression checks. Authentication, upload, and publishing browser tests must mock GitHub mutations; do not create test posts or images in the live repository.

## Loading performance

The hero uses responsive WebP sources and the header uses a small, high-density portrait. Initial page headings remain visible while below-fold content retains scroll animations. Article images receive native loading hints during Jekyll rendering. Analytics keeps its existing queue and measurement ID, with its library requested during an idle period after parsing; it remains excluded from `/write/`.

See [the performance review](docs/PERFORMANCE.md) and [measured results](docs/performance-results-2026-11-19.json) for the controlled mobile comparison, verification, and hosting/cache limitations. No production package dependencies or additional build service were added.

## Edit and publish

Edit page content in the root HTML files, the shared header/footer in `_layouts/default.html`, navigation in `_data/navigation.yml`, and shared design in `assets/css/site.css`. The contact details, portrait, and 22 certificates remain in their existing locations.

Committing to `main` triggers the repository’s existing **pages build and deployment** workflow. Keep its current GitHub Pages configuration and the `CNAME` for `ilyasferozi.me`. The separate Perspectives repository uses its own [publication workflow](docs/PERSPECTIVES.md).

## Contact form

The contact page uses Web3Forms with the configured public form access key in `contact.html`. Fields include the visitor’s name, email, and message, with a hidden honeypot and hCaptcha verification. The recipient’s email address is managed by Web3Forms and must not be added to public pages, links, metadata, or scripts. The Web3Forms client script loads only on the contact page; its compact widget fits mobile screens. Submissions include the verification token, and the widget resets after each sending attempt. JavaScript keeps visitors on the page and displays pending, success, and retry states. Verification requires JavaScript; a LinkedIn link remains available. Styling and behavior live in `assets/css/contact.css` and `assets/js/contact.js`.

In the Web3Forms dashboard, enable **hCaptcha** as the form’s preferred captcha to require verification on every API submission. The website blocks unverified submissions in the browser, while Web3Forms controls enforcement on the server. See the [Web3Forms hCaptcha guide](https://docs.web3forms.com/getting-started/customizations/spam-protection/hcaptcha).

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
