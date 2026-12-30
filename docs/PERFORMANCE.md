# Performance plan and results

The largest measured mobile delay came from the same 592,098-byte illustration on the Perspectives homepage and sign-in page. A 390-pixel phone at 2× density now requests a 73,242-byte version. The original stays available for social previews. On the portfolio homepage, repeated layout work during scrolling and several small blocking stylesheets offered the clearest opportunities.

## Prioritized tasks

| Priority | Completed task | How to verify |
| --- | --- | --- |
| 1 | Right-size the coast illustration, reserve the introduction’s height while fonts load, and honor responsive covers in featured articles and story cards. | Check the selected image in the network panel and watch the headline during a cold load. |
| 1 | Separate account checks from article rendering. Defer Firestore for signed-out visitors and load author editing tools when needed. Keep Firebase Auth restoration and all role checks. | Run the session tests with anonymous, remembered, missing-marker and revoked accounts. |
| 2 | Combine shared and homepage styles during Jekyll builds, load thumbnail assets only where used, and serve a small tab icon. | Check for two stylesheets on the current portfolio homepage and the thumbnail styles on a build with posts. |
| 2 | Batch layout reads, update only changed navigation states and remeasure progress after layout changes. | Exercise filtering, keyboard navigation, reduced motion, resizing and back-to-top behavior. |
| 2 | Let the browser render before requesting Analytics and Clarity. Keep the queues, private-page exclusions and storage checks. | Intercept both vendors and check initialization, blocked requests, short visits and duplicate prevention. |
| 3 | Add a repeatable mobile performance check alongside the existing publication and browser tests. | Run the commands below on fresh builds. |

## Cold mobile results

| Page | FCP, ms | LCP, ms | First-party bytes | Requests | CLS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Portfolio home | 1,136 → 1,004 | 1,136 → 1,004 | 76,840 → 44,724 | 17 → 10 | 0 → 0 |
| Perspectives home | 832 → 828 | 4,380 → 1,592 | 764,672 → 245,926 | 13 → 12 | 0.0031 → 0.0058 |
| Perspectives sign-in | 740 → 688 | 5,168 → 1,588 | 785,430 → 216,491 | 26 → 22 | 0.0006 → 0.0006 |

The largest improvement came from reducing image transfer. On Perspectives, the first text appeared at about the same time and the illustration finished 2.79 seconds earlier. The small increase in measured layout shift stayed well below the 0.1 threshold. The portfolio transferred 42% fewer first-party bytes, largely because browsers use a 48-pixel tab icon and still have the full-size Apple touch icon available.

First contentful paint (FCP) is when the first text or image appears. Largest contentful paint (LCP) measures when the largest visible element appears. Cumulative layout shift (CLS) estimates unexpected movement. The bytes column sums first-party encoded response bodies, including icons and excluding headers. These are medians of five visits per page and version, starting from commit `4c7b45a`. The standalone export and portfolio were built from the same source for each version.

Chromium 156 used a 390 × 844 viewport, 2× pixel density, 4× CPU slowdown, 150 ms latency and a 1.6 Mbps download limit. Each visit started in a new browser context. A local server used gzip for text. The signed-out Firebase state was simulated and other external requests were blocked. These measurements exclude live hosting latency, third-party execution, real sign-in time and visitor interaction latency. Compare these numbers only with runs using the same setup.

## Reproduce

Use the repository Ruby bundle, Python Playwright and Chromium. Run from the project root. The exporter expects a new destination.

```sh
out=$(mktemp -d)
bundle exec jekyll build --destination "$out/portfolio"
bundle exec jekyll build --config _config.yml,scripts/perspectives/standalone.yml --destination "$out/raw"
python3 scripts/perspectives/export.py "$out/raw" "$out/public"
python3 scripts/check-performance.py "$out/portfolio" "$out/public" --runs 5 --detail
python3 scripts/check-session.py "$out/public" "$out/portfolio"
python3 scripts/perspectives/check.py
node --test scripts/check-analytics.mjs scripts/check-portfolio-runtime.mjs
```

For the Node browser tests, install Playwright or set `PLAYWRIGHT_MODULE` and `CHROMIUM_PATH`. To compare with an older build, run the current measurement script against that build's two output directories with `--baseline`. Only use that flag on the reference version. Normal runs check layout stability, overflow, resource failures, the mobile illustration size, excess homepage stylesheets and unexpected database or editor downloads. Timings vary with the host, so the script reports them without a hard time cutoff.

## Maintenance

- Keep editing the individual stylesheets. Jekyll builds `base.css` and `home.css` from the files named in their include lists.
- To regenerate the three checked-in WebP files, use ImageMagick with `magick assets/perspectives/coast.webp -resize 768x -strip -quality 75 -define webp:method=6 assets/perspectives/coast-768.webp`. Repeat for widths 480 and 1100. Preserve the original for sharing.
- After deployment, compare field data for the two origins separately. Prioritize the 75th percentile for mobile LCP, CLS and interaction to next paint (INP). The usual good thresholds are 2.5 seconds, 0.1 and 200 milliseconds respectively. Recheck the homepage with real article covers as the publication grows.

---

# Earlier Lighthouse review — 19 November 2026

The site was reviewed for mobile rendering, image delivery, script execution, loading behavior, caching, and layout stability. Changes preserve the website’s design, navigation, contact protection, blog administration, and existing article files.

## Controlled mobile measurements

These are medians of three Lighthouse 12.8.2 runs per page and version, using Chromium 156, a 412 × 823 mobile viewport at DPR 1.75, simulated 150 ms RTT / 1.6 Mbps, and 4× CPU slowdown. Exploratory runs were excluded from the standardized comparison. Every summarized run completed without Lighthouse runtime errors or warnings. The individual samples and settings are in [the results JSON](performance-results-2026-11-19.json).

| Page | Performance score | Largest contentful paint | Total blocking time | Layout shift |
| --- | --- | --- | --- | --- |
| Home | 90 → 95 | 2.61 s → 1.52 s | 296 ms → 271 ms | 0 → 0 |
| About | 85 → 92 | 3.03 s → 1.13 s | 381 ms → 344 ms | 0 → 0 |

Home’s measured transfer fell from 279,666 to 242,323 bytes, and About’s from 262,487 to 216,700 bytes. These totals include the retained Analytics library. Mobile portrait delivery itself fell from one 48,994-byte image to an 8,072-byte hero variant plus a 2,178-byte header image. Larger displays can select higher-resolution sources.

The public PageSpeed API returned HTTP 429. The environment’s direct Chromium connection could not validate its proxy certificate, and automatic approval review rejected a persistent, home-wide certificate-store change because it would broaden trust for future browser sessions. No such change was performed. For a safe comparison, the two site builds were served locally with gzip, the same Analytics library was fetched using normal TLS verification and replayed locally, and Analytics collection requests were blocked. No certificate checks were disabled. This controls the comparison but omits production-origin connection/hosting latency: the numbers are **lab results, not a live PageSpeed score or real-visitor Core Web Vitals**. Lab blocking time is not a measurement of visitors’ INP. Scores vary with device, connection, and test-host load.

## Changes

- **Responsive portraits.** The hero offers 256, 384, 640, and 864-pixel WebP sources with sizes matched to its layout. The shared 32-pixel header uses a 96-pixel version for sharp high-density rendering. Every derivative comes from the same original portrait; framing, aspect ratio, CSS geometry, the original JPEG, full-size WebP, and favicons are preserved.
- **Initial content stays visible.** Reveal setup batches layout reads and immediately reveals content already inside the viewport. Interior-page headings no longer wait for an opacity entrance animation. Below-fold reveal animations, reduced-motion support, keyboard navigation, filters, and the active section rail remain available.
- **No ineffective portrait pointer work.** The square profile frame already disables transforms in CSS. It no longer installs tilt listeners that performed layout measurements without a visible effect. Other portrait styles retain their effects, with geometry measured once per animation frame.
- **Analytics yields to rendering.** The original `dataLayer`, `gtag`, measurement ID, queued initialization, and single config remain. A small deferred first-party loader requests the Analytics library during an idle period after HTML parsing, with a 2,000 ms timeout request and a timer fallback. It does not wait for unrelated image or captcha requests. Analytics remains excluded from the administrator page. The timeout depends on main-thread availability; very short visits may leave before deferred loading completes. Queue/request tests do not prove Google’s receipt.
- **Native article image hints.** `_includes/article-content.html` adds missing lazy-loading and asynchronous-decoding attributes to rendered body images before the browser’s preload scanner runs. Existing author attributes, image dimensions, responsive sources, and article text are preserved. Covers retain their eager/high-priority behavior. The progressive JavaScript fallback also honors explicit attributes. Actual fetching remains the browser’s decision and may happen before an image enters the viewport.

- **Stable captcha space.** The contact form reserves the compact widget’s 164 × 144-pixel area and displays its iframe as a block. In a delayed-widget fixture at 320 and 390 pixels, submit-button movement fell from about 152 pixels to zero, and widget-induced CLS fell from about 0.048–0.051 to zero. Verification is still required before submission; no live captcha was solved or message sent during testing.

When an article has no cover, its first body image keeps eager loading because it may be the main image visible on arrival. Later images receive lazy hints, and explicit author choices still take precedence. Empty cover values do not render a broken cover image.

## Verification

The official GitHub Pages Jekyll builder completed successfully. Validation covered 21 exact-string article rendering cases, native offscreen-image request behavior, JavaScript enhancement with explicit eager/synchronous hints, 10 navigation/interaction regression groups, nine Analytics queue/loading cases, and mocked administrator/contact regressions. Desktop and mobile visuals, six viewport widths, square portrait geometry, the 32-pixel header, nine rail sections, filters, research tabs, reduced motion, and no-JavaScript readability were checked. GitHub writes, form submission, and Analytics collection were mocked in functional tests; no real article was changed or deleted by those tests.

## Deliberate limits

- The live server already compresses CSS/JavaScript. Lighthouse found no material first-party unused-CSS savings in these runs. Rules were not removed on the basis of one viewport, and no minifier or production dependency stack was introduced.
- Google Analytics remains the largest external script. Its full library still has a measurable CPU and transfer cost; deferring it does not remove that cost or make third-party code smaller.
- Observed production responses use ETags and `Cache-Control: max-age=600`. GitHub Pages/its delivery layer controls these headers; static repository files cannot safely override them. The existing per-build asset query version was retained to prevent stale interface files after deployment. It invalidates unchanged CSS/JS after a new build, which is a known repeat-visit tradeoff. Reliable per-file fingerprints would need a supported build step or a generated manifest; Jekyll/Liquid here provides no built-in SHA/MD5 filter. No unsupported filter, service worker, or fragile cache workaround was added.
- Real-user INP and hosting/network variation still require field data. These changes improve the measured pages without claiming that every visitor, device, route, or third-party service has a perfect score.
