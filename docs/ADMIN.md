# Connect Google administration to GitHub Pages

For expanded author profiles, see [Author profiles](AUTHOR-PROFILES.md), including the coordinated deployment and Firestore rules activation steps.

Open [Editorial dashboard](https://perspectives.ilyasferozi.me/admin/) with the **same Google account that reviews contributions today**. The dashboard recognizes the existing reviewer as permanent owner. It will show the setup panel until the new rules and publisher are connected. Complete owner setup before inviting writers.

This installation uses the existing Firebase Spark project `my-website-86ff5` and the public GitHub Pages repository. It uses neither Cloud Functions nor Firebase Storage. No DNS change is needed. Keep this Firestore database dedicated to the site. The publisher has database access, including private data, so restrict who can edit the workflow and its code on main.

## 1. Create a GitHub App

1. Open [New GitHub App](https://github.com/settings/apps/new). Pick a unique app name such as **Ilyasferozi Editorial Publisher**. Use `https://ilyasferozi.me` for the homepage. Leave callback URLs blank, disable webhooks and choose installation **Only on this account**.
2. Under repository permissions give **Contents** read and write and **Pages** read-only. GitHub adds metadata read access automatically. Leave other permissions unset. Create the app.
3. Record the numeric **App ID**. Under **Install App** choose only **ilyasferozi121-svg/Ilyasferozi.me**. Generate a private key in the app settings.
4. In [Repository Actions secrets](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/settings/secrets/actions) create **DESK_APP_KEY** with the entire PEM file including the header and footer. Keep it private. Never place it in website code, a variable, chat, an issue or a repository file.
5. In [Repository Actions variables](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/settings/variables/actions) create **DESK_APP_ID** with the numeric App ID. Leave **DESK_ENABLED** unset for now.

## 2. Give the publisher short-lived Google access

Use [Google Cloud Shell](https://console.cloud.google.com/cloudshell?project=my-website-86ff5) as the project owner. Run the commands below in a fresh Cloud Shell directory. Review the setup script before executing it.

```bash
git clone --depth 1 https://github.com/ilyasferozi121-svg/Ilyasferozi.me.git
cd Ilyasferozi.me
cat scripts/publisher/setup-google.sh
bash scripts/publisher/setup-google.sh
```

The script enables Google identity and Firestore APIs and creates a dedicated service account with the Cloud Datastore User role. It restricts Google federation to this repository ID and owner ID, this workflow on main and the scheduled or manually dispatched events. It creates no Google private key. Keep this identity pool dedicated to the publisher. If an organization policy blocks the setup, resolve that policy before continuing. No billing upgrade is part of this procedure.

Set the Actions repository **variable** named **DESK_PROVIDER** to the full path printed by the script. For this project, the default path is

```text
projects/1064353826809/locations/global/workloadIdentityPools/editorial-publishing/providers/github-actions
```

The workflow also accepts `1064353826809` as shorthand for this path. The provider must already exist in Google Cloud. Allow several minutes for IAM changes to propagate. When testing a workflow update, use **Run workflow** on **main**. Rerunning a failed job uses the workflow from its original commit.

For the [Perspectives migration](PERSPECTIVES.md), keep the same project, publisher and owner. An active owner can obtain the updated rules in **Publication settings → Advanced publication settings → Security and access → Check Firestore rules → Copy owner rules**. The new rules restrict publishing queue reads to the owner and each job’s creator.

## 3. Connect the existing Google accounts

1. Confirm that [Editorial publishing](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/actions/workflows/publish.yml) appears in Actions and that repository Actions are enabled. If the workflow file was excluded by an integration permission, add the supplied workflow file at `.github/workflows/publish.yml` on main first.
2. Resolve any interrupted publications and keep a backup of local drafts. Keep a copy of your existing [Firestore rules](https://console.firebase.google.com/project/my-website-86ff5/firestore/rules).
3. Open [the dashboard](https://perspectives.ilyasferozi.me/admin/) in your original reviewer account. Choose **Copy rules**. In the dedicated project, replace the previous desk rules with the personalized rules and click **Publish**. If there are unrelated collections, merge their policies first. Never publish the raw template with the placeholder owner ID.
4. Create the Actions repository variable **DESK_ENABLED** with value `true`. Choose **Run workflow** on **main** in Editorial publishing. The first successful run registers existing profiles and pending submissions, preserves suspensions and writes a private health record. No automatic approval of pending work takes place.
5. Refresh the dashboard. Verify the Owner label, connected publisher and existing accounts. Open the Google writing desk on your original device to sync the prior owner library. Keep the backup until you can see it on a second device. If another browser holds an older library, import its backup explicitly.
6. For the first real publication use a reviewed article you intend to publish. Monitor **Publishing queue**, the GitHub Actions run and the Pages deployment. The next check marks the commit as deployed. The website accepts only Google sign-in. Revoke old writing tokens in GitHub after checking they are unused by other tools.

## Daily use

Open your profile picture at the top right to reach the dashboard, writing tools and **Account settings**. Use **Publication settings** for changes that affect contributors. Save submission changes separately from article subjects. Submission changes take effect when saved. Subject changes must go through the publishing queue. Expand **Administration** to find accounts, publishing and activity. When you edit another author, the menu shows their name above the profile sections. **Back to Authors** returns to the directory.

On phones and tablets, swipe left from your picture to open the drawer or right across its header to close it. You can also tap your picture, tap outside the drawer or use the close button. On desktop, **Collapse sidebar** and **Expand sidebar** switch between icons and labels. Point to an icon or focus it with the keyboard to see its label. Press Escape to close the panel.

Select your header photo and choose [My profile](https://perspectives.ilyasferozi.me/profile/) to find the writing, editorial, people and settings tools available to your account. If you also have a contributor profile, **My contributions** shows your own work. **Review inbox** shows the submitted work awaiting editorial decisions. An administrator submits personal work through the contributor editor. Only another administrator or the owner can review that submission or change or remove the published article. Only the owner can publish personal portfolio articles from **My Writing**.

- **Article subjects → Edit subject choices** lets editors manage the subject choices in the contributor desk. Follow the [activation steps](PERSPECTIVES.md#activate-the-update-on-an-existing-installation) once when upgrading the desk.
- **Advanced publication settings → Security and access** shows the owner the results of the independent review, article subject and profile checks. To verify the full version, open **Check Firestore rules** and compare the published rules from [Firebase](https://console.firebase.google.com/project/my-website-86ff5/firestore/rules). Back up the existing rules before using **Copy owner rules** to update the dedicated project. Publish in Firebase, refresh Publication settings and compare again.
- **Administrators** lets only the owner appoint or demote an approved author. A sensitive role change may prompt for Google reauthentication. The owner's role cannot be reassigned from the dashboard.
- **User accounts** shows website accounts, including people who have signed in since activation. **Suspend** immediately denies protected requests. The visible desk rechecks access on focus and at least once per minute while open. This preserves drafts, public articles and the Google login. Firebase project accounts are managed separately in [Authentication](https://console.firebase.google.com/project/my-website-86ff5/authentication/users).
- **Authors** manages approved profiles. For temporary restrictions use suspension. Removing a profile closes contributor access. Keeping its articles preserves a fixed credit. Removing linked articles requires a separate confirmation.
- **Review inbox** shows submitted profiles and articles. Another administrator must review changes to an administrator's profile. Drafts stay private to their authors.
- **Writing desk** saves a local copy and batches cloud updates every five seconds while editing. Use **Sync now** before switching devices. A conflicting local version is available in **Library → Backups & recovery → Download recovery copy**. A browser profile shared with other people is not private. Use your own device and sign out.
- **Pictures** uploaded from the admin editor get their own publication requests. They can become public before the article. Uploaded chunks are removed after processing. Guest pictures stay in the reviewed submission.
- **[Draft backups](https://ilyasferozi.me/recover/library/)** lets administrators export browser drafts with an existing Google session. Old `/recover/` bookmarks open the Perspectives profile. Legacy encrypted drafts remain in local storage. The site no longer accepts tokens to unlock them.

## Security checks

- In [Firebase Authentication → Sign-in method](https://console.firebase.google.com/project/my-website-86ff5/authentication/providers), keep Google enabled. If GitHub was enabled separately for this project, disable that provider. The site accepts verified Google sessions for every role. The publishing app and backup timer are separate from sign-in and need their existing credentials.

- Turn on [Google 2-Step Verification](https://myaccount.google.com/signinoptions/two-step-verification) for the owner and each administrator. Enable [GitHub two-factor authentication](https://github.com/settings/security) for repository users. Keep recovery codes offline.
- In [GitHub Rulesets](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/settings/rules), choose **New ruleset → Import a ruleset** and select [protect-main.json](../assets/protect-main.json). Check that the target is `main`, enforcement is **Active**, and **Restrict deletions** and **Block force pushes** are checked. Save and confirm both rules are active. These settings preserve ordinary updates by the publisher. Keep repository write access limited to the owner and trusted integrations. Site editors only need Google access.
- In [Publication settings](https://perspectives.ilyasferozi.me/admin/#settings), expand **Advanced publication settings** and download the ruleset under **Publishing repository**. To verify database permissions, open **Security and access → Check Firestore rules**. Paste a copy of the currently published rules from Firebase and select **Compare rules**. The comparison runs locally against your personalized template. It checks the pasted copy only.
- To compare the live release with the tested template using your own account, open [Google Cloud Shell](https://shell.cloud.google.com/) as the Firebase project owner. Run the following in a clean checkout with Node 22 or newer. The checker only reads the published rules and checks the owner against the configured hash. It accepts line ending and outer whitespace differences. No rules, owner IDs or credentials are printed.

```bash
git clone --depth 1 https://github.com/ilyasferozi121-svg/Ilyasferozi.me.git desk-check
cd desk-check
GOOGLE_ACCESS_TOKEN="$(gcloud auth print-access-token)" node scripts/publisher/check-rules.mjs
```

If the comparison fails, review the [published rules](https://console.firebase.google.com/project/my-website-86ff5/firestore/rules) before changing them. Back up the current release first. Use the personalized owner rules from the dashboard for this dedicated database. Publishing the raw template would remove owner access.

## Operations and recovery

GitHub schedules the editorial queue every ten minutes, starting at minute 02 UTC. Perspectives checks the latest revision every ten minutes starting at minute 06. A delayed schedule can leave approved writing waiting. Install the [private Google Apps Script backup timer](BACKUP-TIMER.md) to check for changes every minute and request the editorial workflow about every three minutes.

In **Publishing queue**, **Committed** means the change is in the public repository. **Deployed** requires the portfolio build to include that commit. For guest articles, authors and credits, the public Perspectives revision must also include it. A newer revision counts when it contains the commit. The next editorial run confirms release. **Delayed publication?** links to both workflows for the owner. **Overdue** means the last successful connection to the queue was over 45 minutes ago.

Transient errors keep a processing job retryable. A failed review returns to the inbox. Reopen a changed article before editing again. Failed images need to be uploaded again. If a Pages build fails, inspect the Pages workflow, fix the build and rerun it. Monitor Firestore reads, writes and storage in Firebase Usage and monitor Actions use on GitHub. Free quotas still apply.

To pause publication, stop the backup timer if installed, then set **DESK_ENABLED** to `false` and wait for any current run to finish. Keep the new access rules in place so blocked accounts remain blocked. Retain the database and reconcile pending jobs before switching versions. To revoke access remove the app installation, revoke the app key and remove the service account's IAM bindings.

See [Perspectives email](EMAIL.md) to enable welcome messages, submission receipts, editorial feedback and publication links through Resend.

## Checks

Use Node 24 and run these commands from the repository root. Emulator tests use anonymous fixtures and a disposable local Git repository.

```bash
npm ci --prefix scripts/firebase
npm test --prefix scripts/firebase
node scripts/check-authoring.cjs
node --test scripts/publisher/check-rules.test.mjs
node --test scripts/check-*.mjs
bundle exec jekyll build
```
