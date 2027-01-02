# Set up the publishing backup in Google Apps Script

Only the site owner needs to do this once. Keep this project private. Contributors and other editors continue using Google sign-in.

## 1. Create the timer project

1. Open [Google Apps Script](https://script.google.com/home/projects/create) with your Google account. Create a standalone project named **Perspectives publishing backup**.
2. Open [BackupTimer.gs](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/blob/main/scripts/publisher/BackupTimer.gs), choose **Copy raw file**, and replace the sample code in **Code.gs** with the copied script. Save the project.
3. Keep sharing restricted to yourself. Anyone who can edit this project can read its Script Properties. There is no need to deploy it as a web app.

## 2. Connect GitHub privately

1. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) named **Perspectives backup timer**, owned by **ilyasferozi121-svg**. Set an expiration date and a reminder to renew it.
2. Under **Only select repositories**, choose **Ilyasferozi.me** and **Perspectives**. Under **Repository permissions**, set **Actions** to **Read and write** and **Contents** to **Read-only**. GitHub includes metadata access automatically. Leave other permissions unset.
3. Generate the token. In Apps Script, open **Project Settings** (gear) → **Script Properties** → **Add script property**. Enter `PUBLISHING_TOKEN` as the property and paste the token as its value. Choose **Save script properties**.
4. Keep the token out of chat, website fields, files and source code. It can run workflows on the two selected repositories. The timer needs no Firebase credentials or private key.

## 3. Install and verify

1. In the Apps Script editor, select **testConnection** in the function menu and click **Run**. Review the Google authorization prompt. The test reads GitHub workflow status and the public release. Look for **Both workflows and the public release are readable** in **Execution log**.
2. Select **installTimer** and click **Run**. Open **Triggers** (clock) and check for one time-driven trigger named **checkPublishing**. Running the installer again replaces that trigger.
3. Open **Executions** after a few minutes. A successful check can report that a workflow is recent or running, or that Perspectives is current. When a check is requested, confirm the run in [Editorial publishing](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/actions/workflows/publish.yml) or [Publish Perspectives](https://github.com/ilyasferozi121-svg/Perspectives/actions/workflows/publish.yml). A successful dispatch confirms write access. Check [Publishing queue](https://perspectives.ilyasferozi.me/admin/#queue) for the latest check time.

## How it works

Every five minutes the timer checks both GitHub workflows. It requests the editorial workflow if no run is active and the last start was at least nine minutes ago. It requests a Perspectives rebuild if its public revision differs from the portfolio's main branch and no run is active or recently started. Both requests use the existing workflows on main. Review and publication permissions stay in Firebase and the publisher. Scheduling, builds and CDN updates can still take time.

For HTTP 401 or 403, check the token expiration date, selected repositories and permissions. Update only the stored property when rotating the token, then rerun **testConnection**. For an urgent manual check, run **Editorial publishing**, then **Publish Perspectives** after the article is committed. The next editorial check confirms deployment.

To stop the backup, run **removeTimer** and verify the trigger is gone. Delete the script property and revoke the timer token in GitHub when retiring it. The GitHub schedules remain independent.

## Alerts

To update an existing timer, replace its source with the latest BackupTimer.gs and keep the current trigger and private properties. Open the time-driven trigger and choose a failure notification frequency. The timer reports failed or timed-out recent checks and runs waiting longer than 45 minutes. It continues to check the other site independently. A later eligible check can request a retry.

This timer watches publishing. For encrypted copies of the private database, follow [Data backup and recovery](DATA-BACKUP.md).
