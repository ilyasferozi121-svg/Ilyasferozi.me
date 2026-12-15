# GitHub contributor desk

Visit [Write with us](https://ilyasferozi.me/contribute/) over HTTPS. The desk uses the GitHub API, GitHub Issues and GitHub Pages. No additional server or DNS configuration is needed. Each approved writer has a homepage at `/authors/<github-username>/`.

## Open the inbox once

1. As `ilyasferozi121-svg`, create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) with an expiration. Select only `Ilyasferozi.me`. Give **Contents** and **Issues** read and write access. Keep repository Issues enabled.
2. Sign in at **Blogs → Write with us**. Select **Create and download review key**. Keep the private JSON file in secure storage with a backup. Anyone who has it can decrypt submissions, including past submissions. Never share it or commit it to GitHub.
3. Select the same downloaded file and choose **Verify and publish public key**. The browser checks that the key works, then commits only its public half to `assets/contributor-public-key.json`. Authors can now prepare submissions. Until this step, they can still sign in and save drafts.
4. On later visits, sign in and choose that private file to unlock the inbox locally. Sign out when finished. The separate personal Markdown editor at `/write/` still works as before.

Losing the private key makes past submissions unreadable. If this happens, remove the public key file from the repository, set up a new pair and ask contributors to submit fresh copies. Retain the previous private key if it is still available. Rotating a GitHub token does not change the owner's review key.

## Apply and submit

1. Create an expiring fine-grained GitHub token for your own account with public read access. Do not request write access to the site. Sign in to the contributor desk and fill out your profile. Include only information you agree to publish, including your GitHub identity and avatar.
2. Choose **Save draft**. Encrypted drafts and the information needed to read feedback stay in this browser on this device. Only the same valid token can reopen them. Before replacing the token, clearing site data or changing devices, use **Download readable copy** and protect that unencrypted copy. The desk does not upload an author's saved drafts.
3. Select **Prepare submission**, then **Copy encrypted text** and **Open GitHub issue**. On GitHub, use the same account, keep the generic title, paste only the encrypted text into the description and create the issue. The sender's username, time, issue activity, ciphertext and approximate message size are public. Never put the original writing, a token, a review key or private feedback in a public issue.
4. Return to the desk and select **Refresh** to see the status or read encrypted feedback. For requested changes, revise the draft and create a new issue using the new encrypted text.
5. After profile approval, select **New article**. Use blank lines for paragraphs and start a separate paragraph with `## ` for a heading. Other text is escaped and published literally. Large submissions must fit GitHub’s issue size limit after encryption.

## Review and publish

The owner can request changes, decline a submission or choose **Approve and publish**. The desk verifies the issue creator and unchanged issue body before accepting a decision, and requires an approved profile for articles. Only grant repository write access to people authorized to publish directly. GitHub enforces those repository permissions.

Profiles are stored in `_authors/<login>.html`. The numeric GitHub account ID protects existing profiles from reassignment. Keep the same GitHub username while contributing. A username change requires owner coordination to preserve links. Articles use the issue creation day and issue number for a stable filename under `_posts/`. Review corrections to published guest articles with the contributor and update the approved HTML in GitHub. Approved content and Git history are public.

Feedback is sent as an encrypted issue comment, then the issue is closed. If the commit succeeds but the comment or closure fails, check the repository and resolve the issue before retrying. The desk checks the latest 1,000 relevant issues and the first 100 comments per submission. GitHub Pages rebuilds after a commit. Check the Pages workflow for the deployment result.

## Privacy and tests

Tokens go directly to `api.github.com` and are held only in memory. Sign out after use. A token-derived key encrypts local drafts using AES-GCM. Each submission uses a new AES-GCM key wrapped with the owner's RSA-OAEP public key. Authenticated data binds the submission to its GitHub account ID and random reference. Only the public part of the owner's key is sent to GitHub. Use a trusted device and keep sensitive personal information out of the writing.

Run these commands at the repository root with Node.js 24, Ruby and the locked gems.

```sh
node --test scripts/check-contributors.mjs
node scripts/check-authoring.cjs
JEKYLL_ENV=production bundle exec jekyll build
```

The contributor tests use the browser modules with simulated GitHub responses. Keep GitHub writes mocked during tests.
