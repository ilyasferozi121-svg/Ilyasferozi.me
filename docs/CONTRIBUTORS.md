# Contributor desk

The public site stays on GitHub Pages. A Cloudflare Worker at `desk.ilyasferozi.me` checks GitHub identity, stores private work in D1, and publishes approved work to `ilyasferozi121-svg/Ilyasferozi.me` on `main`. The same Worker serves the approved author homepages on individual custom domains.

## One-time setup for the site owner

Use a computer with Node.js 22.19+ or 24, npm and access to the Cloudflare account managing `ilyasferozi.me`. Confirm that `desk.ilyasferozi.me` is available. Preserve existing DNS records for the main website and email.

1. From the repository root, install the tools, test them and sign in to Cloudflare.

   ```sh
   cd worker
   npm ci
   npm test
   npx wrangler login
   npx wrangler whoami
   ```

2. Select the correct account and create the database once. Reuse the existing database on later deployments.

   ```sh
   npx wrangler d1 create ilyas-contributors
   ```

3. In `worker/wrangler.toml`, replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the database ID from Cloudflare. Keep the binding named `DB`. The database ID is a resource identifier. Never place tokens in this file.
4. From `worker/`, apply the schema, check the bundle and deploy the Worker. Cloudflare provisions DNS and TLS for its custom domain.

   ```sh
   npx wrangler d1 execute ilyas-contributors --remote --file schema.sql
   npx wrangler deploy --dry-run
   npx wrangler deploy
   curl -fsS -H 'Origin: https://ilyasferozi.me' https://desk.ilyasferozi.me/v1
   ```

   Expect `{"ready":true}` once the database and domain are available. Only the main site origin can use the desk in a browser. Keep request headers and bodies out of logs, tracing and analytics. Do not cache the desk API. Set Cloudflare rate limits on the desk hostname for public traffic.
5. Publish the site changes to the existing Pages branch, including the Jekyll collection configuration. On the main site, open **Blogs → Write with us**. Check sign-in and sign-out with the appropriate accounts. The form stays disabled when the service is unreachable. The health check only verifies database connectivity. Approval commits real public files, so use the automated tests for trial posts.

## Writing and reviewing

- Each author creates an expiring fine-grained GitHub personal access token for their own account. Public read access is enough for GitHub’s authenticated user endpoint. Never grant contributors write access to the site. Never share the owner key.
- Authors enter their own key at `/contribute/`. It is held in tab memory and sent by HTTPS to the site Worker, which forwards it to GitHub on each authenticated request. The application does not save keys in D1, browser storage, URLs, or Git. Sign out when done. Revoke a lost key in GitHub settings.
- Applicants save or submit a profile. Only the applicant can retrieve a private draft through the desk. Submission shares that version with the owner. D1 administrators can access database contents. The person’s name, biography, optional details, GitHub ID, handle and GitHub avatar become public on approval. Do not submit sensitive documents, private contact data or passwords.
- The owner signs in at the same desk using an expiring fine-grained token scoped to this repository with **Contents → Read and write**. The Worker verifies the GitHub login, numeric owner ID against the repository, and administrator permission. The existing personal editor at `/write/` still sends its token directly to GitHub.
- Select a submission to read the exact version. **Request changes** sends private feedback and lets the author revise it. **Decline** closes that submission. **Approve and publish** writes the approved snapshot to GitHub and triggers a Pages build. The author checks the desk for decisions. No email is sent.
- After profile approval, authors can save private essays and submit them for individual review. Separate paragraphs with blank lines. Start a section with `## ` in its own paragraph. The service treats other text literally and escapes HTML and Liquid. Profile changes require fresh approval. The previous profile stays public until the new version is approved.
- Profile files live in `_authors/<handle>.html` and guest essays in `_posts/` as HTML. The existing owner editor handles Markdown posts. For corrections to published guest articles, review the correction with the contributor and edit the approved HTML in GitHub. Use the desk for profile updates so D1 retains the current file SHA. Each author is tied to their immutable GitHub ID. Their initial approved handle is the permanent page address.
- D1 retains drafts, decisions and past submissions until the operator removes them. Establish a retention and deletion process before inviting contributors. Public files also persist in Git history.

## Give an approved author a subdomain

The main site automatically builds `/authors/<handle>/` after approval. Once it loads, add a custom domain to the same Worker for that author. For example, for the approved handle `sara`, append the following block to `worker/wrangler.toml`. Use the actual approved handle and check the hostname is unused.

```toml
[[routes]]
pattern = "by-sara.ilyasferozi.me"
custom_domain = true
```

Keep the desk route and all previous author routes. Run `npx wrangler deploy` from `worker/` and check that the new HTTPS address shows the right profile and links to their published articles. This step is required for each author. No wildcard DNS record or GitHub Pages CNAME change is needed. The Worker serves only the root page of approved author hosts and keeps navigation and the canonical URL on the main site.

## Validation and recovery

Run `npm test` in `worker/` to exercise Worker requests with local D1 and mocked GitHub. No real keys or writes are used. Run `node scripts/check-authoring.cjs` and `JEKYLL_ENV=production bundle exec jekyll build` at the repository root for the original editor and public site. Restart Jekyll when changing `_config.yml`.

If a publication is interrupted, refresh the review queue and wait at least one minute. **Retry publication** checks the exact file in GitHub before writing again. For a conflict, inspect the repository and reviewed version before reconciling changes. A confirmed commit still depends on the GitHub Pages build. Check the Pages workflow if a confirmed article is missing.
