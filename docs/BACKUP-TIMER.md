# Faster publishing with Google Apps Script

The site owner can run this private timer without keeping a computer on. It checks the portfolio and Perspectives once a minute. It can request an editorial check about every three minutes and a Perspectives build after the portfolio revision changes. Both ten-minute GitHub schedules remain available if the timer stops. Build times and service delays vary.

The timer requests the existing workflows on main. Approval, publication permissions and deployment confirmation stay in the existing publisher. For encrypted database copies, see [Data backup and recovery](DATA-BACKUP.md).

## Upgrade an existing publishing timer

1. Open the **Perspectives publishing backup** project in [Apps Script](https://script.google.com/home). Use the same account that installed the original trigger. Keep the existing **PUBLISHING_TOKEN** Script Property and any unrelated project files. Keep the previous code privately if you want to revert.
2. Open [BackupTimer.gs](../scripts/publisher/BackupTimer.gs), choose **Copy raw file**, replace the old timer code in **Code.gs** and save.
3. Run **installTimer** once. Saving alone leaves the old five-minute trigger in place. The installer tests connectivity, creates a one-minute trigger and removes old **checkPublishing** triggers belonging to this account in this project. If the test or trigger creation fails, the previous trigger remains.
4. Follow [Verify the timer](#verify-the-timer). Avoid installing a second copy in another project or account. Duplicate timers would not share a lock.

## First installation

1. Open [Google Apps Script](https://script.google.com/home/projects/create) with your Google account. Create a standalone project named **Perspectives publishing backup**. Keep sharing restricted to yourself. Anyone who can edit this project can read its Script Properties.
2. Open [BackupTimer.gs](../scripts/publisher/BackupTimer.gs), choose **Copy raw file**, replace the sample code in **Code.gs** and save. No web app deployment is required.
3. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) named **Perspectives backup timer**, owned by **ilyasferozi121-svg**. Set an expiration date and a reminder to renew it.
4. Under **Only select repositories**, choose **Ilyasferozi.me** and **Perspectives**. Set repository **Actions** to **Read and write** and **Contents** to **Read-only**. GitHub includes metadata access automatically. Leave other permissions unset.
5. Generate the token. In Apps Script, open **Project Settings** (gear) → **Script Properties** → **Add script property**. Enter `PUBLISHING_TOKEN` as the property and paste the token as its value. Choose **Save script properties**. Keep it out of chat, website fields, files and source code.
6. In the Apps Script editor, select **installTimer** from the function menu and click **Run**. Review the Google authorization prompt. The timer requires access to external requests, script properties and triggers. It needs no Firebase credentials.

## Verify the timer

1. In **Execution log**, look for **Both workflows and the public release are readable** and **Installed a single one-minute publishing timer**. Run **testConnection** to repeat only the read checks. They do not dispatch a workflow.
2. Open **Triggers** (clock) and confirm there is one time-driven **checkPublishing** trigger. Choose the failure notification frequency. Open **Executions** a few minutes later to check the recurring activity.
3. Confirm the next requested run in [Editorial publishing](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/actions/workflows/publish.yml). A successful dispatch confirms write access. Check [Publishing queue](https://perspectives.ilyasferozi.me/admin/#queue) for the latest check time.
4. When the next approved change reaches the portfolio main branch, watch [Publish Perspectives](https://github.com/ilyasferozi121-svg/Perspectives/actions/workflows/publish.yml). Check that the [public revision](https://perspectives.ilyasferozi.me/revision.txt) catches up. A later editorial run confirms delivery. A current publication needs no extra build.

## Timing and quotas

- The timer checks the portfolio main branch using its Git ref. A verified matching release is cached for up to five minutes. A new commit invalidates that result immediately on the next eligible check. A Perspectives request requires a valid public revision that differs from main.
- A script lock, a check for active GitHub runs and a minimum gap of 165 seconds between timer requests per workflow prevent repeated dispatches. The gap allows slight timing drift between one-minute ticks. A failed or timed-out workflow delays timer retries until nine minutes after its start. A job waiting over 45 minutes raises an alert.
- A simulated day with regular one-minute ticks, unchanged content, no other runs and no delays uses 3,456 URL fetches, 480 editorial requests and zero Perspectives rebuilds. Each editorial run still checks Firestore and updates its heartbeat even when there is no work. At this cadence a healthy, empty queue typically adds a few thousand document reads and hundreds of writes per day, depending on the email setting and overlap with GitHub schedules.
- Keep both repositories public with standard GitHub-hosted runners to use the existing free setup. Monitor [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas), [Firestore usage](https://console.firebase.google.com/project/my-website-86ff5/firestore/usage) and GitHub Actions usage. Apps Script trigger runtime and URL fetch quotas are shared with other scripts on the account. If limits are close or runs are slow, run **removeTimer** to rely on GitHub's schedules. No billing upgrade is needed.

## Troubleshooting

For HTTP 401 or 403, check token expiration, repository selection and permissions. Update the stored token and rerun **testConnection**. For a failed or stalled workflow, review GitHub Actions and the publishing queue. A failed check for one site still allows a check for the other. For an urgent manual check, run **Editorial publishing**, then **Publish Perspectives** after the change is committed.

To stop the timer, run **removeTimer** in the original Apps Script project and verify the trigger is gone. When retiring the timer permanently, remove its Script Property and revoke the timer token in GitHub. The GitHub schedules remain independent.
