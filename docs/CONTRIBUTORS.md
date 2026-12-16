# Contributor desk

New work uses Google. See [Google administration](ADMIN.md) for the current shared dashboard and publisher. Use [draft recovery](https://ilyasferozi.me/recover/) for earlier encrypted local drafts. The previous setup and direct GitHub publishing instructions below cover the transition period and archive.

Use [Write with us](https://ilyasferozi.me/contribute/) over HTTPS. The owner approves profiles before writers can submit articles and reviews every article before it goes live on GitHub Pages. Each published profile has a homepage at `/authors/<handle>/`. Both sign-in methods use the same website and repository. They have separate accounts, drafts and inboxes.

## Enable Google sign-in as the site owner

Google sign-in is optional. The button appears after you connect a Firebase project. The free Spark plan has [usage limits](https://firebase.google.com/pricing). Keep GitHub Pages as your host. No DNS changes or Cloudflare account are needed.

1. [Create an expiring fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) for `ilyasferozi121-svg`. Limit it to `Ilyasferozi.me` and grant **Contents → Read and write**. Sign in at [Set up Google sign-in](https://ilyasferozi.me/contribute/#google-setup). You can also sign in from the desk and select **Set up Google sign-in**. The GitHub review key is only for the separate GitHub inbox.
2. In [Firebase Console](https://console.firebase.google.com/), create a **new, dedicated project**. Analytics is optional. Choose **Add app → Web** (the `</>` icon), give the app a nickname and register it. Leave Firebase Hosting unchecked.
3. In **Build → Authentication → Sign-in method**, enable **Google**, select a support email and save. Under **Authentication → Settings → Authorized domains**, add `ilyasferozi.me` without `https://` or a path.
4. In **Build → Firestore Database**, create the `(default)` database in **Standard edition**. Choose a location for your data and start in **production mode**.
5. In **Project settings → General → Your apps**, select the web app, then **SDK setup and configuration → Config**. Paste the public `firebaseConfig` block into the setup page. Never share or paste a service account JSON file, private key, password or GitHub token into this field.
6. Select **Check configuration** and then **Choose your reviewer Google account**. Use the account that will review all Google submissions. Confirm the email above the generated rules. If you chose the wrong account, reopen setup before publishing rules.
7. Choose **Copy rules**. In this dedicated project's **Firestore Database → Rules**, replace the current rules with the generated text and select **Publish**. This replaces all database access rules, so use a project dedicated to the desk. The generated rules include your specific Firebase user ID. The repository template alone will not grant you access.
8. Return to the desk and select **Verify rules and enable Google sign-in**. Allow a minute for the rules to take effect if you see a permission error. The desk checks reviewer access and a forbidden read before saving the four public web app settings and a hash of the reviewer ID to `_data/contributor_firebase.json`. When GitHub Pages finishes deploying, reload the desk.

### Write with Google

Select **Continue with Google** and choose a verified account. Fill out your public profile. Select **Save draft** to resume on another device or **Submit for review** to send the current version to the editor. Use **Refresh** to check for feedback. After your profile is approved, choose **New article**. Authors using Google never need a GitHub account, repository or access token.

### Write an article in full screen

Once your profile is approved, select **New article** or reopen an editable draft, then tap **Full-screen editor**. The same editor works for Google and GitHub authors.

1. Enter the article title and start writing. Highlight words to make them bold or italic, or add a link. Choose **Heading** or **Subheading** from the paragraph menu. On a phone, open **More tools** (•••) for lists and quotations.
2. Open **Details** to add a required summary and optional topics. Choose **Preview** to read the formatted article. The pen icon returns to editing.
3. Choose **Save draft** or press Ctrl/Command+S. Check the status at the bottom. Google saves to your account. GitHub keeps an encrypted draft in this browser.
4. **Done** returns your text to the form. Save or submit before leaving the desk. When ready, use **Details** and **Continue to submission**, then **Submit for review** with Google or **Prepare submission** with GitHub. The editor reviews your submission before it appears on the site.

You can also edit Markdown directly in the article field. Pasting into the visual editor inserts plain text. The review and published page use the same formatting rules. External images, raw HTML and Liquid directives cannot run in guest articles.

### Add an image to an article

1. Place the cursor where the image belongs. Tap the picture icon beside **Link** in the full-screen toolbar.
2. Choose a JPG, PNG or WebP file up to 12 MB. Check the preview and write a short image description for screen readers.
3. Choose **Insert image** and **Save draft**. Tap a picture in the visual editor to change the description, replace it or remove it. Use **Undo** to restore a picture you just removed.

The browser compresses a copy to JPEG and strips the original file metadata. Transparent areas become white. The copy shares the article’s 40,000-character limit with your text. If you run out of space, remove an image or shorten the article. In Markdown view, keep each image reference intact. Reviewers can see the image once you submit the article. It becomes public with the approved post.

### Add or change your profile picture

1. Sign in at [Write with us](https://ilyasferozi.me/contribute/) using the account you used for your profile. Choose **Choose picture** on a new profile, or **Add profile picture** or **Change profile picture** on an existing one.
2. Select your own JPG, PNG or WebP file, up to 12 MB and at least 128 pixels wide and tall. Adjust the zoom and position. **Undo** returns to the picture you had when you opened the form.
3. You can save a draft without a picture. A picture is required to submit a new or updated profile. Google authors select **Submit for review**. GitHub authors select **Prepare submission** and finish sending the encrypted issue.
4. Your current picture stays public while the editor reviews your changes. Once approved, the new picture appears in the [author directory](https://ilyasferozi.me/authors/) and on your author page. If a profile is already in review, wait for the editor's decision before submitting another version.

The browser creates a compressed square JPEG from your crop. Only that square is saved with the profile. The public layout displays it inside a circle. Approved photos remain in public Git history after replacement. Existing profiles retain their previous initials or GitHub avatar until their first picture is approved.

### Review Google submissions

Sign in with the reviewer Google account. You can request changes or decline with feedback. To publish, enter your GitHub owner token in **Owner GitHub token** and select **Connect publishing**. Review the selected version and choose **Approve and publish**. Sign out when done.

A publication in progress locks that version. If the connection breaks, refresh, reconnect the token and choose **Retry publication**. The desk reuses the same file and checks the existing content. If an existing profile has been edited directly on GitHub, resolve the discrepancy with its approved Firestore record before retrying. Check the GitHub Pages workflow to confirm deployment.

### Data and access

- Firebase Authentication handles Google identity. Firestore stores drafts, submissions, feedback and approved profiles. The desk rules restrict private drafts to their authors and allow only the configured reviewer to make decisions. Firebase project administrators can access stored data through the console. Limit project administrator access and monitor your Firebase quotas.
- Google account email addresses and Firebase user IDs stay out of published files. Approved profile fields, article content and Git history are public. Choose your profile details accordingly. The desk generates a stable handle from the initial name and a short hash. Changing your name keeps the original URL.
- Keep a copy of the deployed rules. To disable Google access, deny all Firestore reads and writes in the dedicated project, disable Google in Authentication and remove `_data/contributor_firebase.json` from the site. This preserves existing publications and stored drafts. Re-enable with the same project to retain accounts and draft ownership.

## Manage authors

Open [Manage authors](https://ilyasferozi.me/contribute/#authors) and sign in with the reviewer Google account. The **Manage authors** button is also available from the owner inbox. **Review submissions** returns to pending applications and articles.

### One-time update for an existing Firebase project

Earlier rules do not accept the profile picture field. The current version handles photos in Firestore without requiring Firebase Storage. If **Update Firestore rules** appears, choose **Copy rules**. Select **Open Firestore rules** and confirm you are in the dedicated project for this website. Replace the current rules with the generated version and choose **Publish**. Wait a minute, then choose **Check again** in the dashboard. This preserves the reviewer identity, existing profiles and submissions. If the database contains unrelated collections or custom policies, merge the new desk rules instead of overwriting those policies.

### Find, edit and manage a published profile

Connect the owner's GitHub token with **Contents → Read and write** for this repository. The Google reviewer can manage both Google and GitHub profiles. The separate GitHub owner sign-in can manage GitHub profiles and view published Google profiles. The private GitHub review key is only required to open encrypted issues.

Search by name or profile address. The directory lists **approved authors**, their public profiles and linked guest articles. Pending applications remain in the review inbox. Accounts that only signed in and private drafts stay outside the directory.

- **Edit profile** updates the public fields and keeps the profile address and account identity. Use **Save and publish** to commit the change. A Google profile also updates its approved copy in Firestore.
- **Suspend** blocks new submissions and approval of pending work from that account. Existing profiles and articles remain public. **Reactivate** restores access. Firestore rules enforce Google suspensions. The GitHub desk checks a restriction record keyed by a hash of the numeric account ID. GitHub users may still open issues independently, but the desk blocks publication for restricted accounts.
- **Delete author** removes the public profile and closes that account's contributor access. Keep articles with a fixed author credit by default or choose to remove them from the site. Type the exact profile address to confirm. Removing articles also requires a second confirmation. The profile and linked article changes are published together in one GitHub commit. A changed site revision stops the operation until you refresh and review the new state.

Deletion retains a minimal access record, the external Google or GitHub account, previous submissions, drafts and Git history. A removed contributor cannot be reactivated from the dashboard. Use suspension for temporary restrictions.

### Recovery

If GitHub saved a profile edit but Firebase was interrupted, refresh and check the published details before choosing **Sync profile**. If a Google deletion is interrupted, **Resume removal** lets you finish the remaining steps. If the profile still exists you can also cancel the removal and restore access. For a pending publication, complete the publication in the review inbox before trying to remove the author. The dashboard works with the profile and article formats generated by the contributor desk. Review manually customized files directly on GitHub.

## Use GitHub sign-in

The GitHub option uses the GitHub API and GitHub Issues. Once Google is enabled, choose **Use your existing GitHub desk** to access it.

### Open the GitHub inbox once

1. As `ilyasferozi121-svg`, create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) with an expiration. Select only `Ilyasferozi.me`. Give **Contents** and **Issues** read and write access. Keep repository Issues enabled.
2. Sign in at **Blogs → Write with us**. Select **Create and download review key**. Keep the private JSON file in secure storage with a backup. Anyone who has it can decrypt submissions, including past submissions. Never share it or commit it to GitHub.
3. Select the same downloaded file and choose **Verify and publish public key**. The browser checks that the key works, then commits only its public half to `assets/contributor-public-key.json`. Authors can now prepare submissions. Until this step, they can still sign in and save drafts.
4. On later visits, sign in and choose that private file to unlock the inbox locally. Sign out when finished. The separate personal Markdown editor at `/write/` still works as before.

Losing the private key makes past submissions unreadable. If this happens, remove the public key file from the repository, set up a new pair and ask contributors to submit fresh copies. Retain the previous private key if it is still available. Rotating a GitHub token does not change the owner's review key.

### Apply and submit with GitHub

1. Create an expiring fine-grained GitHub token for your own account with public read access. Do not request write access to the site. Sign in to the contributor desk and fill out your profile. Include only information you agree to publish, including your GitHub identity and chosen profile picture.
2. Choose **Save draft**. Encrypted drafts and the information needed to read feedback stay in this browser on this device. Only the same valid token can reopen them. Before replacing the token, clearing site data or changing devices, use **Download readable copy** and protect that unencrypted copy. The desk does not upload an author's saved drafts.
3. Select **Prepare submission**, then **Copy encrypted text** and **Open GitHub issue**. On GitHub, use the same account, keep the generic title, paste only the encrypted text into the description and create the issue. The sender's username, time, issue activity, ciphertext and approximate message size are public. Never put the original writing, a token, a review key or private feedback in a public issue.
4. Return to the desk and select **Refresh** to see the status or read encrypted feedback. For requested changes, revise the draft and create a new issue using the new encrypted text.
5. After profile approval, select **New article**. Choose **Full-screen editor** to format your article. Large submissions must fit GitHub’s issue size limit after encryption.

### Review and publish GitHub submissions

The owner can request changes, decline a submission or choose **Approve and publish**. The desk verifies the issue creator and unchanged issue body before accepting a decision, and requires an approved profile for articles. Only grant repository write access to people authorized to publish directly. GitHub enforces those repository permissions.

Profiles are stored in `_authors/<login>.html`. The numeric GitHub account ID protects existing profiles from reassignment. Keep the same GitHub username while contributing. A username change requires owner coordination to preserve links. Articles use the issue creation day and issue number for a stable filename under `_posts/`. Review corrections to published guest articles with the contributor and update the approved HTML in GitHub. Approved content and Git history are public.

Feedback is sent as an encrypted issue comment, then the issue is closed. If the commit succeeds but the comment or closure fails, check the repository and resolve the issue before retrying. The desk checks the latest 1,000 relevant issues and the first 100 comments per submission. GitHub Pages rebuilds after a commit. Check the Pages workflow for the deployment result.

### GitHub privacy

Tokens go directly to `api.github.com` and are held only in memory. Sign out after use. A token-derived key encrypts local drafts using AES-GCM. Each submission uses a new AES-GCM key wrapped with the owner's RSA-OAEP public key. Authenticated data binds the submission to its GitHub account ID and random reference. Only the public part of the owner's key is sent to GitHub. Use a trusted device and keep sensitive personal information out of the writing.

## Tests

Run these commands at the repository root with Node.js 24.12 or newer, Ruby and the locked gems.

```sh
node --test scripts/check-contributors.mjs scripts/check-author-management.mjs scripts/check-writing.mjs
node scripts/check-authoring.cjs
npm ci --prefix scripts/firebase
npm test --prefix scripts/firebase
JEKYLL_ENV=production bundle exec jekyll build
```

The tests use simulated GitHub responses. The Google suite uses the Firebase SDK with simulated identities and a local Hidane Firestore emulator. It checks access rules, revision handling and recovery from interrupted publication without writing to live accounts. After deployment, use separate reviewer and author Google accounts to check the real sign-in popup and permissions.
