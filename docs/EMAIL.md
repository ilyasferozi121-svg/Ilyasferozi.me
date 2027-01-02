# Perspectives email

The existing [Editorial publishing workflow](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/actions/workflows/publish.yml) processes the private Firestore queue through [Resend](https://resend.com/). GitHub schedules it every ten minutes and can delay runs. This uses the [existing publisher](ADMIN.md), with no additional database, Cloud Function or service account key.

## Activate delivery

1. Leave `DESK_MAIL_ENABLED` unset during rollout. Deploy these changes from `Ilyasferozi.me` on `main`, including the updated workflow. Wait for the Perspectives build to pick up the revision. Confirm that **Publication settings → Advanced publication settings → Security and access** shows **Editorial email** when you sign in as the owner.
2. Back up the current [Firestore rules](https://console.firebase.google.com/project/my-website-86ff5/firestore/rules). In [Perspectives account security](https://perspectives.ilyasferozi.me/admin/?security#settings), open **Check Firestore rules → Copy owner rules**. Confirm the new rules include `deskMail` and `deskSystem/mail`. Review the changes and publish the personalized rules for the dedicated default database. Preserve any unrelated policies. Never publish the raw `REVIEWER_UID` placeholder. Compare the published rules in the dashboard. The previous comparison predates this feature.
3. In [Resend Domains](https://resend.com/domains), verify a sending domain you control. A dedicated subdomain such as `mail.ilyasferozi.me` can keep sending records separate. Use the exact DNS names and values Resend provides for SPF, DKIM and bounce handling. Preserve existing inbox MX records and the website's Pages records. Keep a real, monitored mailbox for editorial replies.
4. Create a [Resend API key](https://resend.com/api-keys) with **Sending access** restricted to that domain. Add these three **repository secrets** under [Ilyasferozi.me → Settings → Secrets and variables → Actions](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/settings/secrets/actions). Enter each address as a single plain mailbox. The examples below are illustrative.

   | Secret | Value |
   | --- | --- |
   | `RESEND_API_KEY` | Domain-restricted sending key |
   | `DESK_MAIL_FROM` | Verified sender such as `notifications@mail.ilyasferozi.me` |
   | `DESK_MAIL_INBOX` | Monitored review and Reply-To mailbox such as `editorial@ilyasferozi.me` |

5. In [Check Perspectives email](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/actions/workflows/check-email.yml) choose **Run workflow** on **main**. This sends a single fixed test message to the editorial mailbox. It has no Google credentials and does not process any submissions. Confirm the test arrived before enabling notifications. Re-running the same job uses the same delivery key.
6. Ensure the [publisher is active](ADMIN.md) with `DESK_ENABLED=true`. Create the [Actions repository variable](https://github.com/ilyasferozi121-svg/Ilyasferozi.me/settings/variables/actions) **DESK_MAIL_ENABLED** with value **true**. Wait for **Deliver Perspectives notifications** to succeed. Running the workflow manually also processes real approved publications. Refresh the dashboard to see the queue setting. A successful first run with zero messages confirms activation only.
7. With an account you control, check the first new registration and a real submission. Verify receipts in [Resend Emails](https://resend.com/emails), confirm the destination mailbox received the message and check a reply reaches the editorial inbox. Never share the key or post personal data in public workflow logs. Anyone able to edit the trusted workflow on main could access its secrets.

## What gets sent

| Event | Recipient and message |
| --- | --- |
| New writing desk account | One welcome with the publishing guide. Existing accounts and repeat logins get no welcome. |
| Profile or article submitted, including resubmission | Author receipt and a separate editorial inbox alert while still awaiting review. |
| Changes requested or declined | Author receives the decision, the editor's feedback and a link to the desk. |
| Profile or article approved | Author receives confirmation once the publisher has committed the approved version. |
| Article deployed | Author receives the public link after the publisher confirms that the release includes the approved commit. |

Saving drafts, editing published work and retrying a publish do not trigger new submission emails. Author replies go to the configured inbox. Editors reply from that mailbox. No inbound mail is imported into Firestore.

## Privacy, monitoring and recovery

- The browser creates event documents with the account, submission or review write. Rules require matching source changes and prevent browser reads and edits of the queue. Older tabs may need a refresh after activation. Only the publisher creates approval and publication events.
- Delivery looks up the author's Google email in `deskAccounts` and skips blocked or removed accounts. The provider receives the address, the message and any included feedback. Avoid sensitive details in editorial feedback. Unpublished article text, photos and draft titles are excluded.
- The worker processes up to 20 due messages per run. It logs only counts or a generic failure. A provider acceptance is distinct from inbox delivery. Review bounces, suppressions and usage in Resend. Check Firestore usage and set provider sending limits appropriate to your plan.
- The worker uses a conditional Firestore write and a stable Resend idempotency key per event. It defers uncertain responses with increasing delays, up to seven attempts within 23 hours of the first attempt. Invalid requests (HTTP 400 or 422) are marked failed. Check the provider before manually contacting anyone after an uncertain result.
- A completed `deskMail` document records its type, status, finish time, attempt count and optional provider ID or failure code. Its ID may identify a user or submission. The receipt replaces the queued feedback and drops the due timestamp. Keep these documents private and apply your retention policy. Check `failed` or `skipped` receipts in the Firebase console. Queue entries left by an outage remain private until processed.
- To stop delivery, set `DESK_MAIL_ENABLED=false` and wait for a successful scheduled run before removing secrets or turning off the publisher. Deleting the variable alone skips the step and leaves the old Firestore switch in place. If urgent, revoke the sending key in Resend. After reactivation, events created before the new activation are skipped.

## Local checks

Run from the portfolio repository with Node 24 and the Firebase test dependencies installed. These use simulated delivery, a disposable Firestore emulator and a local Git repository.

```sh
node --test scripts/publisher/*.test.mjs
npm test --prefix scripts/firebase
```
