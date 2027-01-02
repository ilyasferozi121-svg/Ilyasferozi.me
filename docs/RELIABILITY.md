# Reliability roadmap for the portfolio and Perspectives

The public sites keep static Jekyll pages. The authenticated writing desk uses Google sign-in and Firestore. Each phase builds on the previous phase. Checkmarks refer to implementation and local verification. See the activation checklist before relying on external services.

## 1. Protect work and catch failures

- [x] Automate private, encrypted snapshots of the editorial database and test recovery independently of production.
- [x] Recover pending edits after interruptions and preserve copies on sync conflicts.
- [x] Alert editors to publisher delays, failed requests and stale checks.
- [x] Run automated checks on proposed changes to both sites.

## 2. Limit the cost of growth

- [x] Save changed drafts independently and keep old libraries readable.
- [x] Fetch dashboard counts and load editor lists in pages.
- [x] Give compressed guest pictures their own private storage and publish static image files after approval.
- [x] Bound search and archive rendering work without removing no-script access.

## 3. Reduce publication delays

- [x] Wake background publishing and deployment on queue changes and retain the scheduled fallback.
- [x] Let readers choose whether to sync saved public links through their account.
- [x] Monitor queue health and run repeatable offline load checks.

## 4. Evaluate migrations

- [x] Use measurements and operational requirements to decide when moving the database, publishing platform or public renderer would pay off.

## Activation checklist

The portfolio and Perspectives share this source repository. The separate Perspectives repository already builds the publication from the portfolio’s main branch. No change to its workflow, DNS, database provider or hosting plan is required.

1. **Protect drafts first.** On every device with unsynced work, open Library, download the private JSON backup, sync and close old writing tabs. Retain those files until a second device can reopen the drafts. Start the [private database backup](DATA-BACKUP.md) and run a restore drill before relying on scheduled copies. The backup tool can be run from the proposed branch before release.
2. **Merge and let both builds finish.** Confirm the Perspectives release revision and the portfolio build before opening the desk. The first successful administrator library edit converts the old library to individual records in a single transaction. Existing accounts keep the same IDs. A new device fetches all parts once. Subsequent opens reuse verified local drafts. Limits are 100 drafts and 7.2 MB compressed. Existing browser storage quotas still apply. After conversion, retain the new draft reader on any rollback. An older editor cannot read the new format.
3. **Enable the new private records.** As owner, open [Security and access](https://perspectives.ilyasferozi.me/admin/?security#settings), expand **Check Firestore rules**, and back up your current published rules. Use **Copy owner rules** from the new site. Review the differences, retain unrelated policies and publish the personalized version in the [Firestore rules console](https://console.firebase.google.com/project/my-website-86ff5/firestore/rules). The repository template contains a placeholder. Only the personalized version belongs in Firebase. Compare the published copy in the dashboard and reopen the desk. Keep the new media reader and access rules available if rolling back after a submission has used them.
4. **Verify as a reader and writer.** Confirm a merge from Account settings on your own device, then verify the saved links on a second device. Merging is manual. A deleted item can return from another browser and clearing the account copy leaves browser copies intact. Open a private article draft and check for the separate-picture guidance. The previous rules still support inline images, with their original size limit, and local reading. No one-time rewrite of old submissions is required.
5. **Choose operational extras.** Run the optional [publishing listener](PUBLISHING-LISTENER.md) on the private computer for event-driven publishing. Update the [backup timer](BACKUP-TIMER.md) if installed. Enable workflow failure notifications in your own GitHub settings. Review the dashboard for a publisher check older than 45 minutes, failed jobs and queues that repeatedly fill a 100-job batch.

## Performance and costs

- Guest media uses one private Firestore attachment document per illustrated submission. It holds up to eight locally compressed JPEGs. Saving that document and its parent is atomic. Readers get cacheable static files only after approval. This keeps the existing free-tier architecture. It still consumes storage, document operations and bandwidth. Git history may retain previously published media even if a post is later removed.
- The dashboard uses aggregate counts and reads related data in batches. Most lists start with 20 items. Directory searches continue across pages with a limit per click. Counts can show a dash when unavailable. Missing composite indexes use document order with dates sorted within each page. For global newest-first order, create only the indexes requested by Firebase for your enabled views. Expected collection indexes include `deskJobs` on actor and descending created, and `deskSubmissions` on uid and kind, uid and kind and status, status alone, or kind and status, each followed by descending updated. Equality fields use ascending order.
- The archive caches search text, limits the visible list to 20 cards per page and preserves shareable filters and browser history. The complete static HTML still downloads so readers without JavaScript can use the archive. The portfolio defers offscreen card layout in supporting browsers.
- Check the [Firestore usage dashboard](https://console.firebase.google.com/project/my-website-86ff5/firestore/usage) and GitHub Actions usage regularly. Start with existing allowances. No billing switch is included. If the project has billing already, usage is subject to that plan. Choose [daily encrypted copies in private Drive](DAILY-BACKUP.md) or a private machine with available disk. The listener is optional and can be left off.

## Verification and future decisions

Run `bash scripts/check-sites.sh` with the dependencies from the Check portfolio and Perspectives workflow. It builds both configurations, exports the static publication and runs local database, publisher, backup, reader, editor and browser checks. It requires no production sign-in. The archive fixture uses 600 guest articles, 12 authors and 120 portfolio articles. It measures synchronous filtering including layout in Chromium, separate from network and server timings. A 100-draft fixture checks warm cache reads and changed-only writes. These are controlled tests. Production costs, active devices, live queue delays and reader traffic are separate measurements.

| Signal to track | First response | When to consider a migration |
| --- | --- | --- |
| Mobile 75th percentile LCP exceeds 2.5 s or interaction latency exceeds 200 ms | Check images, archive size and client work | Consider build-time archive splitting or Astro if static build or transfer growth persists |
| Publication repeatedly exceeds 30 minutes or queue batches stay full | Check the listener, workflow failures, retries and release revision | Consider a managed queue worker if the required turnaround exceeds what scheduled checks and the private machine can deliver |
| Database reads or storage approach the current quota | Inspect list sizes, index fallback, backup frequency and image volume | Consider object storage for larger images. Evaluate PostgreSQL if cross-collection reporting, relationships and transactions dominate the workload |
| Most public pages need personalized server responses | Keep private features in the desk and measure what the public reader actually needs | Evaluate a server-rendered framework if prebuilt pages can no longer meet the requirement |

Keep Jekyll, GitHub Pages, Firebase Auth, Firestore and ProseMirror for this release. Current measurements and editorial needs do not justify the operating cost or migration risk of a full rewrite.
