# Publishing Perspectives

[Perspectives](https://ilyasferozi.me/perspectives/) has its own navigation, guest articles, topics, author profiles and guidelines. The portfolio homepage lists the two most recent personal articles. [My Writing](https://ilyasferozi.me/blogs/) lists all of Mohammad Ilyas’s personal writing.

## Editorial workflow

1. Sign in at [My profile](https://ilyasferozi.me/profile/). All Google sessions, private drafts, roles and reviews stay on ilyasferozi.me.
2. The owner’s new articles in the writing desk go to My Writing. A new article published by another administrator uses that administrator’s approved author profile and goes to Perspectives. Editing an article preserves its existing credit.
3. Contributors [apply with a profile](https://ilyasferozi.me/contribute/#profile). An administrator reviews [profile requests](https://ilyasferozi.me/contribute/#applications) and [article submissions](https://ilyasferozi.me/contribute/#submissions). Contributors can follow feedback from My profile. Administrators who submit as contributors need a second reviewer.
4. Check [the queue](https://ilyasferozi.me/admin/#queue) for publishing jobs. [Guest articles](https://ilyasferozi.me/admin/#guest-articles) and [portfolio articles](https://ilyasferozi.me/admin/#articles) have separate lists. The latest guest article leads the publication. Topic pages use the article’s tags. The homepage topics and icons are configured in `_data/perspectives.yml`.

The existing publisher writes approved files to this repository. A post with `author_handle` or a retained `author_credit` belongs to Perspectives. Posts without either field are personal. When removing an author, keeping the credit keeps their articles in Perspectives. The original article and author paths remain usable.

## Connect the subdomain

The publication works at /perspectives/ until the last step. Leave the main repository’s Pages settings and CNAME unchanged. Only the second repository needs a new Pages configuration. No Firebase change, additional login or personal access token is required.

The [publishing workflow](https://github.com/ilyasferozi121-svg/Perspectives/blob/main/.github/workflows/publish.yml) is installed. A [backup copy](../scripts/perspectives/publish.yml) is available for recovery.

1. In [Perspectives → Settings → Pages](https://github.com/ilyasferozi121-svg/Perspectives/settings/pages), select **GitHub Actions** as the source. Save **perspectives.ilyasferozi.me** as the custom domain. Verify domain ownership if GitHub requests it.
2. After GitHub has accepted the custom domain, add a DNS-only CNAME record for just **perspectives** pointing to **ilyasferozi121-svg.github.io**. Leave the main domain and www records alone. No DNS provider integration is needed.
3. The workflow checks the Pages settings every 15 minutes. To deploy sooner, run **Publish Perspectives** on main from [Actions](https://github.com/ilyasferozi121-svg/Perspectives/actions). Check that the **deploy** job succeeded. A successful **build** with **deploy** skipped may mean that Pages setup is still pending. Check the run summary for instructions.
4. Open **Check public release** in the latest deployment. If GitHub is still issuing the certificate, the run reports a warning and skips **Verify the deployed revision and public pages**. Wait until that step passes before enabling **Enforce HTTPS**. It checks the live revision, six public pages and the sitemap over HTTPS. If the step was skipped during setup, run the workflow manually to check again.
5. Only when the publication works over HTTPS, add the following setting to the portfolio’s [_config.yml](../_config.yml) and publish the change.

```yaml
perspectives_url: https://perspectives.ilyasferozi.me
```

The main site will then link directly to the subdomain and redirect old publication URLs there. The publication build strips the /perspectives prefix, keeps /authors/ and guest /blogs/ paths, and creates its own sitemap. If the subdomain becomes unavailable, remove the setting and rebuild the portfolio to restore local publication pages.

## Operations and verification

The second workflow checks public main every 15 minutes and skips deployment if the revision is already live. GitHub can delay scheduled jobs or disable them after prolonged inactivity. Run the workflow manually to publish immediately or re-enable it in Actions. For urgent corrections or removals, check the public URL after both workflows complete.

Run `python3 -B scripts/perspectives/check.py` at the repository root with Python 3.10+, Ruby 3.3 and the Gemfile dependencies installed. It builds temporary fixtures for portfolio articles, guest writing, image references, retained credits, redirects and standalone pages. These fixtures stay outside the production source tree.

To reproduce the standalone build locally, use a fresh directory for each export.

```sh
out=$(mktemp -d)
JEKYLL_ENV=production bundle exec jekyll build --config _config.yml,scripts/perspectives/standalone.yml --destination "$out/site"
python3 scripts/perspectives/export.py "$out/site" "$out/public"
```

Only the public directory is deployed. It contains the publication pages, their styles and scripts, and referenced article images. The deployment job has Pages write permission. It does not need write access to the portfolio repository or access to Firebase.
