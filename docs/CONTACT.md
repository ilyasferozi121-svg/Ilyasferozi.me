# Portfolio contact form

The static site calls a separate Cloudflare Worker. It sends plain text through Resend to a single private mailbox. Reply in your mail app to contact the visitor. Their address is self-reported. Replying from Gmail reveals your sending address unless you use a verified alias. No author accounts, publication workflows or Firestore rules are involved.

## Set up before merging

1. In [Resend API Keys](https://resend.com/api-keys), create a separate key named Portfolio Contact with **Sending access** limited to the verified domain `mail.ilyasferozi.me`. The Worker sends as `notifications@mail.ilyasferozi.me`. Keep the existing Perspectives key intact.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/), open **Turnstile → Add widget**. Name it Portfolio Contact. Add hostname `ilyasferozi.me`, choose Managed, and save. Keep both keys available.
3. Under **Workers & Pages → Create application**, start a Hello World Worker named `portfolio-contact`. Click Deploy, then Edit code. Replace the entire starter module with [worker.mjs](../scripts/contact/worker.mjs) and deploy. No packages or build step are needed.
4. Under **Settings → Variables and Secrets**, add the following production values and deploy the changes. Keep all private values out of GitHub and browser code.

| Name | Type | Value |
| --- | --- | --- |
| TURNSTILE_SITE_KEY | Text | Public widget site key |
| TURNSTILE_SECRET_KEY | Secret | Widget secret key |
| RESEND_API_KEY | Secret | New domain-restricted key |
| CONTACT_TO | Secret | Your full Gmail address, without a display name |

5. Under **Settings → Domains & Routes → Add → Custom Domain**, use `contact.ilyasferozi.me`. If that hostname already has a service, stop before replacing it. Leave the portfolio root, MX, and Resend records alone. Optionally disable the workers.dev route. Consider rate limiting POST requests to /submit if traffic spikes.
6. Open https://contact.ilyasferozi.me/submit and check for JSON containing only the public sitekey. A 503 means a setting is absent or the destination is invalid. This readiness check does not test the API credentials or delivery.
7. Merge the portfolio changes to main. Wait for GitHub Pages to publish, then hard refresh https://ilyasferozi.me/contact/. Submit a short test using another address you control. Check [Resend Emails](https://resend.com/emails) for **Delivered** and confirm arrival in Gmail. Click Reply and verify the recipient before sending. Keep the previous form account until the new path works.

## Troubleshooting

The browser keeps text on failure. Inspect the /submit status in the browser Network panel. A 400 indicates invalid fields, 403 indicates origin or Turnstile rejection, 429 indicates throttling, and 502 indicates a verification or delivery service failure. Check the widget hostname, matching keys, sender domain and sending permission. A successful POST confirms Resend accepted the request. Check Gmail spam and Resend events for delivery. Avoid sharing request bodies or secrets. To roll back, revert the migration commit and wait for Pages to rebuild.

Run the offline tests with `node --test scripts/contact/*.test.mjs` on Node 24.
