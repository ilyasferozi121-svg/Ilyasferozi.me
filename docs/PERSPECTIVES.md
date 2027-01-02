# Publishing Perspectives

See the [journal benchmark and reader guide](JOURNAL-REVIEW.md) for the search index, pitch builder, collection settings, citations and verification checklist.

[Perspectives](https://perspectives.ilyasferozi.me/) has its own navigation, guest articles, topics, author profiles and guidelines. The portfolio homepage lists the two most recent personal articles. [My Writing](https://ilyasferozi.me/blogs/) lists all of Mohammad Ilyas’s personal writing.

## One writing desk

Open **Perspectives** from the portfolio and choose **Sign in** in the publication header. The portfolio has no account menu. The publication and writing tools share one header identity and Google login. The portfolio sends old account and publication bookmarks to [Perspectives](https://perspectives.ilyasferozi.me/). Only `/profile/` offers Google sign-in. A signed-out visitor following a private bookmark signs in there and returns to a tool their role allows. The Google account, Firebase project, Firestore records and publisher stay the same. Browsers keep sessions separate by site, so everyone signs in once on Perspectives. The photo menu and remembered session then work across the publication and private tools.

- **My Portfolio** is for the owner. Write and manage personal articles, reopen drafts or preview the portfolio. New personal articles appear under [My Writing](https://ilyasferozi.me/blogs/).
- **Perspectives** includes profile requests, the review inbox, guest articles and authors. Administrators manage contributors and publish other authors’ work. They submit their own articles and profile changes to the owner or another administrator for review. They cannot edit or remove their own published articles. For earlier drafts, open **Editorial drafts and backups**, choose **Continue** beside the draft and use **Copy to my contributor drafts** on the Publish step. Review pictures in the new copy before submitting. The original stays in the library.
- **Administration** includes settings, accounts, activity and publishing. Only the owner can appoint administrators or see the entire publishing queue. Other administrators see their own jobs.
- **Authors** manage their photos and profiles, write in the full-screen editor, save private drafts, submit articles and read feedback. New applicants can apply from the same profile page.

The publisher checks the existing article at the requested Git revision before editing or deleting it. A post with an explicit approved `author_handle` or retained `author_credit` belongs to Perspectives. Missing, ambiguous or detached bylines require the owner to make changes. Removing an author while keeping their articles preserves the credit.

## Article domains and tags

A domain is the article’s primary subject. Tags describe places, people or specific issues. For example, an article about Balochistan’s water supply might use **Environment & Climate** with **Balochistan**, **Pakistan** and **Water Security**.

- **Readers** can choose a domain and add tags on [Articles](https://perspectives.ilyasferozi.me/articles/). An article must match the domain and every selected tag. Click a selected tag to remove it, choose **Clear filters** to start over or copy the address to share the results. [Topics](https://perspectives.ilyasferozi.me/topics/) also works with JavaScript disabled.
- **Contributors** can save drafts at any stage. In the [writing desk](https://perspectives.ilyasferozi.me/contribute/#new) or the full-screen editor’s **Article** panel, pick one domain and add 1–5 tags before submitting. Select a suggestion, press Enter or separate tags with commas. The total limit is 150 characters, including commas. Suggestions come from published Perspectives articles and the starter list in `_data/perspectives.yml`. Drafts stay private.
- **Editors** can complete or correct these fields when approving older or new submissions. The author’s submitted text stays frozen. Requesting changes or declining leaves the original labels in place. Use **Guest articles → Edit** for published contributor submissions.
- **Domain changes** go through [Publication settings → Article subjects → Edit subject choices](https://perspectives.ilyasferozi.me/admin/#settings). Enter one subject per line, then choose **Queue subject changes**. The publisher checks the current list before updating `_data/domains.json`. Removing a choice preserves existing articles and filters. Refresh after deployment before editing the list again. If a pending submission uses a retired domain, choose a current one during review.

Existing article URLs and bylines stay the same. An article without a domain remains visible under All domains and its original tags. The public archive only lists tags used by published articles. A new journal will show **No tags yet** until the first tagged article goes live.

### Activate the update on an existing installation

1. Finish any queued article approvals. Back up your [published Firestore rules](https://console.firebase.google.com/project/my-website-86ff5/firestore/rules). Merge the feature into the source repository and let [Publish Perspectives](https://github.com/ilyasferozi121-svg/Perspectives/actions/workflows/publish.yml) deploy that revision.
2. Sign in as the owner and open [Publication settings → Security and access](https://perspectives.ilyasferozi.me/admin/?security#settings). Under **Check Firestore rules**, click **Copy owner rules**. The dashboard fills in your owner ID. Never publish the raw template containing `REVIEWER_UID`.
3. Paste the personalized rules in the default database’s **Rules** editor, preserve any unrelated policies and choose **Publish**. Until this step, old rules reject drafts containing a domain and the new submission format. Refresh Publication settings, check for the article domain update and compare the published rules.
4. Reopen the contributor desk and verify a draft with a domain and tags can be saved and reopened. Use the next real submission to check the approval, publication and filter links. No DNS, email or billing changes are needed.

## Initial setup and recovery

Keep the main repository’s Pages configuration and CNAME unchanged. The standalone build uses the existing Google login and needs no personal access token. Keep the existing routes active until HTTPS and a real Google sign-in have been verified. Reverting the setting restores those same routes and keeps the portfolio public.

The [publishing workflow](https://github.com/ilyasferozi121-svg/Perspectives/blob/main/.github/workflows/publish.yml) is installed. A [backup copy](../scripts/perspectives/publish.yml) is available for recovery.

1. In [Perspectives → Settings → Pages](https://github.com/ilyasferozi121-svg/Perspectives/settings/pages), select **GitHub Actions** as the source. Save **perspectives.ilyasferozi.me** as the custom domain. Verify domain ownership if GitHub requests it.
2. After GitHub has accepted the custom domain, add a DNS-only CNAME record for just **perspectives** pointing to **ilyasferozi121-svg.github.io**. Leave the main domain and www records alone. No DNS provider integration is needed.
3. The workflow is scheduled every 10 minutes. To deploy sooner, run **Publish Perspectives** on main from [Actions](https://github.com/ilyasferozi121-svg/Perspectives/actions). Check that the **deploy** job succeeded. A successful **build** with **deploy** skipped may mean that Pages setup is still pending. Check the run summary for instructions.
4. Open **Check public release** in the deployment. The job fails if HTTPS cannot be verified. It checks the live revision, public pages, sign-in routes and sitemap, then checks the portfolio links and HTTPS. Enable **Enforce HTTPS** in each repository's Pages settings once the certificate is ready.
5. In [Firebase Authentication settings](https://console.firebase.google.com/project/my-website-86ff5/authentication/settings), add `perspectives.ilyasferozi.me` under **Authorized domains**. Keep the original domain during migration. The build checks this list using public Firebase web configuration.
6. Back up the [published Firestore rules](https://console.firebase.google.com/project/my-website-86ff5/firestore/rules). In [Security and access](https://perspectives.ilyasferozi.me/admin/?security#settings), expand **Check Firestore rules** and choose **Copy owner rules**. Review the difference and publish the personalized rules to the same dedicated project. The rules require an approved profile for administrators, prevent self-review and restrict access to queued work. Refresh Account security to check for the independent review update. Paste the rules from Firebase into **Compare rules** to verify the entire published version and owner ID.
7. In the original writing desk, select **Sync now** and verify the result. For browser-only copies use **Library → Backups & recovery → Download all drafts**. Save any recovery copy too. [Browser draft recovery](https://ilyasferozi.me/recover/library/) can export an administrator’s local backups while the original session is valid. Sign out of the old site there after saving those copies. Older /recover/ bookmarks open the Google profile on Perspectives. Encrypted browser copies from the retired system stay on the device.
8. Test [Google sign-in on Perspectives](https://perspectives.ilyasferozi.me/profile/) over HTTPS. Verify the owner dashboard, synced drafts, author access and sign-out. Also check that returning from **My Writing** through **Perspectives** restores the same account without a new Google prompt. Once verified, add this setting to the portfolio’s [_config.yml](../_config.yml) and publish the change.

```yaml
perspectives_url: https://perspectives.ilyasferozi.me
```

The main site will then link directly to the subdomain and redirect old publication URLs there. Bookmarks for /profile/, /contribute/, /write/ and /admin/ keep recognized sections and article IDs. Arbitrary query strings and fragments are dropped. The publication build strips the /perspectives prefix, keeps /authors/ and guest /blogs/ paths, and creates its own sitemap. If the subdomain becomes unavailable, remove the setting and rebuild the portfolio to restore local publication pages.

## Restrict the Firebase browser key

The [Firebase web key](https://firebase.google.com/docs/projects/api-keys) identifies the project in the browser. Google sign-in and the published Firestore rules control access to accounts, drafts and approvals. The publishing service uses a separate identity.

After both sites have deployed the `strict-origin` policy, open [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials?project=my-website-86ff5) and select the browser key used by this web app. Record its current restrictions first. Under **Application restrictions → Websites**, add these three entries individually.

```text
https://perspectives.ilyasferozi.me/*
https://ilyasferozi.me/*
https://my-website-86ff5.firebaseapp.com/*
```

Perspectives hosts sign-in and the writing desk. The portfolio checks existing sessions for draft recovery. Firebase hosts the Google sign-in helper. These requests need an origin, so the desk and library use `strict-origin` to keep paths and query parameters out of the referrer.

Keep API restrictions in place. Check that Firebase Authentication can use Identity Toolkit and Token Service and that Firestore is available. Review any other apps using this key before removing allowed APIs. Avoid sharing this key with unrelated paid services.

Save and allow up to five minutes. Keep an existing session open and try [signing in](https://perspectives.ilyasferozi.me/profile/) in a separate private window. Confirm your role and open your draft list. If sign-in fails after this change, restore the previous website setting and check the blocked origin before retrying. Keep the API restrictions intact.

## Operations and verification

The second workflow checks public main on a ten-minute schedule and skips deployment if the revision is already live. Set up the [backup timer](BACKUP-TIMER.md) to catch missed checks. GitHub can delay scheduled jobs or disable them after prolonged inactivity. Run the workflow manually to publish immediately or re-enable it in Actions. For urgent corrections or removals, check the public URL after both workflows complete.

Run `python3 -B scripts/perspectives/check.py` at the repository root with Python 3.10+, Ruby 3.3 and the Gemfile dependencies installed. It builds temporary fixtures for portfolio articles, guest writing, image references, retained credits, redirects and standalone pages. These fixtures stay outside the production source tree.

Run `python3 -B scripts/perspectives/check-filters.py` with the same bundle, Python Playwright and Chromium to exercise the reader filters, share links, browser history, mobile layout and empty archive. In `scripts/firebase`, run `npm ci` and `npm test` on Node 24 for the local rules and publication tests.

To reproduce the standalone build locally, use a fresh directory for each export.

```sh
out=$(mktemp -d)
JEKYLL_ENV=production bundle exec jekyll build --config _config.yml,scripts/perspectives/standalone.yml --destination "$out/site"
python3 scripts/perspectives/export.py "$out/site" "$out/public"
```

Run `python3 scripts/check-session.py "$out/public"` with Playwright and Chromium to test the publication session. A second argument pointing to a portfolio build with the subdomain enabled also tests bookmark redirects and local draft recovery. Tests use simulated identities.

Only the public directory is deployed. It includes the public pages, referenced images, client scripts and four private routes excluded from the sitemap, with one Google sign-in form. Personal article bodies, private drafts, queue data and recovery pages stay out of the export. The deployment job needs Pages write permission. No Firebase administrator credentials or write access to the portfolio repository are needed.
