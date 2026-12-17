# Write and publish as the administrator

## Sign in

Open **Perspectives** from the portfolio, choose **Sign in** and select **Continue with Google**. As owner, use **My Portfolio → Writing desk** for personal articles on the portfolio. Other administrators write through **My contributions → New submission** and need another editor to approve their work. See [Google administration](ADMIN.md) for setup, permissions, private drafts and security checks. Use **Sign out** when finished, especially on shared devices. The writing desk does not accept personal GitHub tokens.

## Write in full screen

After signing in, choose **Full-screen editor** to work on the current draft. For a separate article, select **New draft** first. The editor fills the window on phones and computers. Type the title, then press Enter to begin your article.

- Select text and tap **Bold**, **Italic** or **Link**. Use the paragraph menu for headings and subheadings. On phones, **More tools** (•••) also holds lists and quotations.
- Choose **Insert image** beside **Link**. Pick a file or enter an HTTPS image address or site path. Describe the image for readers who use a screen reader. **Upload & insert** queues the image for public release. Tap the image in the visual editor to edit the description, replace the image or remove it from your draft.
- Use **Details** for the introduction, topics and publication date. **Preview** shows the article. Select the pen icon to return to writing.
- The writing desk saves a local copy as you write and syncs it to your private account. **Save draft** or Ctrl/Command+S saves immediately. The footer shows the save status, word count and reading time.
- **Done** returns to the desk. To check your settings before publishing, choose **Details** and **Continue to publishing**. Only **Publish article** or **Update article** sends the article to GitHub.

**More tools** includes **Edit Markdown** and, where supported, **Browser full screen** to hide the browser controls. Advanced drafts with footnotes, responsive image attributes, tables or custom markup open in Markdown view so the source stays intact. Select **Done** to use the citation, media and search tools on the main desk.

## Article library and drafts

Open **Library** to find published articles, local drafts, snapshots and backups. The link to review guest submissions is here too.

Start a new draft for each article. The desk syncs drafts and saved versions to your account. Before changing browsers or moving to the subdomain, choose **Sync now** and wait for **Synced to Google account**. Use **Library → Snapshots and backups → Download all drafts** for an independent backup. If a conflict is reported, download the recovery copy before reloading.

Unsynced changes stay in the original browser. Use [Recover browser drafts](https://ilyasferozi.me/recover/library/) while your original session is valid. Import the saved file through **Library → Snapshots and backups**. Keep downloaded files private and save original pictures separately.

Refresh the published-article library and open an article to revise it. Its repository path, publication date, and URL stay fixed even when its title changes. **Update article** sends the loaded file’s exact GitHub blob SHA. If someone has edited the file since it was opened, the editor stops with a conflict and preserves your draft. Download your work, reopen the current repository version, and reconcile the changes. The GitHub history link contains published revisions; browser saved versions contain local revisions.

Existing frontmatter is preserved when supported. The editor refuses an update when it cannot safely read the original metadata instead of silently discarding it. Such files can still be edited directly in GitHub.

### Delete a published article

1. Sign in at the writing desk, open **Library** and choose **Refresh articles**.
2. In **Published articles**, select the article and choose **Delete selected article** beside **Open article**.
3. The writing desk loads that selected article and shows its title and filename in the nearby confirmation panel. Check both, then type the exact filename shown.
4. Choose **Delete published article** in that confirmation panel. The publisher rechecks the loaded file’s SHA and stops if the article changed in GitHub. **Cancel** closes the panel without removing anything.

Choosing an article or opening the confirmation does not delete it. Existing draft writing is saved before switching articles. You can also open an article normally and use the delete button below its publishing actions. Both controls use the same confirmation and protection checks.

A confirmed deletion removes the article file from `main`. GitHub Pages then rebuilds the Blogs page, homepage previews, related reading, and sitemap without that article. The site can continue to show the old version until deployment finishes. The local writing is retained as a separate recovery draft, and published versions remain recoverable through GitHub history. Deleting an article does not erase repository history or delete image files, which may be used by other articles. **Delete draft** only removes a browser draft; it does not delete a published article.

If a response is interrupted or cannot be confirmed, check the `_posts` folder on GitHub before retrying. If a file changed since you opened it, reopen the current article before deciding whether to delete that version.

## Write and format

Start with the article title and text. Under **Article settings**, open **Summary, topics & date** to add an introduction and topics or change the publication date. Choose today or an earlier date in Pakistan time. The introduction appears to readers and in article listings. Topics are comma-separated and help select related reading.

On the main desk, use the Markdown toolbar and its **More tools** (•••) menu for headings, emphasis, links, lists, quotations, code, dividers, pictures, tables, citations, and references. Ctrl/Command+B, I, and K format selected text. The internal-link picker offers public pages and published articles. The writing view can show both editor and preview, focus on writing, or show just the preview.

Select **Markdown help** next to the word count for examples. The preview shows supported formatting without running pasted HTML or Liquid. In **Before publishing**, choose **Check article** to review the current draft. Run it again after edits. Choose **Download Markdown** to keep a copy.

### Sources and academic writing

Cite claims near the relevant sentence and distinguish evidence from interpretation. A footnote uses a marker and matching definition:

```markdown
A claim supported by a source.[^source-1]

[^source-1]: Author, *Publication title*, publisher, date, [source](https://example.com).
```

Use a References section when appropriate. Include original sources, dates, and enough detail to locate the evidence. Check quotations, statistics, uncertainty, and image rights before publishing. Tables use standard Markdown:

```markdown
| Policy option | Evidence |
| --- | --- |
| Cooperation | Primary sources |
```

The published page builds an optional contents list from at least two section headings, provides accessible footnotes and horizontally scrollable tables, and suggests related articles. Disable the contents option for short articles when appropriate.

### Pictures, captions, and covers

The full-screen toolbar inserts a single image in the body. The file can take a moment to appear on the site while GitHub Pages deploys it. For responsive image sizes, captions, credits or a cover, select **Done** and open **Article settings** on the main desk. Choose **Upload an image** for a file from your device. Choose **Cover image** to paste a cover URL or edit its details.

Insert an HTTPS image URL or a site path beginning with `/`, with useful alternative text. For a device image, choose PNG, JPEG, GIF, or WebP up to 3 MB, describe it, and select body or cover. The editor verifies the file contents and image dimensions. Optimized static pictures receive smaller responsive variants without upscaling. Animated pictures are preserved.

**Upload & insert queues images for publication**, even while the article is a local draft. All required upload confirmations must succeed before the editor inserts the picture. A failed multi-file upload may leave an unreferenced public file; check the repository before retrying. Removing an image from a draft does not delete its uploaded files. Never upload confidential images.

Add captions and credits with the image tools. The portable caption convention is an emphasized paragraph immediately after a standalone image:

```markdown
![Describe the image](/source-assets/blog/example.jpg)

*Explain the image — Credit: Photographer or source*
```

Uploaded static images also include inline kramdown attributes with dimensions and responsive sources, directly after the closing image parenthesis. Keep these attributes on the same line as the image when editing Markdown directly. The optional cover appears above the article, supplies the social sharing image, and serves as the thumbnail on Blogs, homepage previews, and related articles. Choose **The article cover** when uploading, or set its URL under **Customize the article cover**, then publish or update. Without a cover, cards use the first picture in the article; articles with no picture show a styled placeholder. A failed image request also reveals that placeholder. Cover captions and credits are distinct from alternative text.

## Search appearance and publishing

Open **Search & article URL** in **Article settings** to add a search title, a unique description and a readable URL ending for a new article. The visible article title and introduction remain separate. Search and social previews are illustrative: Google and social platforms decide the actual appearance and may choose other text or cache older images. There is no guaranteed title/description character cutoff or preferred article word count.

Choose a clear, descriptive title and slug, write an accurate description, use a logical heading hierarchy, link to relevant pages, and describe informative images. Run publishing checks for metadata, headings, image descriptions, references, and internal links. External links require manual verification; a browser cannot reliably inspect every other site. Review spelling, source accuracy, and the publishing reminders before submitting. Checks help catch omissions and do not promise rankings.

Publishing queues a new `_posts/YYYY-MM-DD-slug.md` file on `main`. Updates retain the existing path and check the original revision. Follow the **Publishing queue** in the dashboard to see whether a request has been committed and deployed. Queued images can become public before the article.

Published articles automatically receive canonical and social metadata, cover-based sharing images when supplied, `BlogPosting` structured data, and sitemap entries. Owner posts link to About. Guest bylines link to the approved profile. See the [contributor guide](CONTRIBUTORS.md) for guest submissions. The original publication date stays intact. An actual update supplies `last_modified_at`; merely rebuilding the website does not make an article appear newly updated.

## Edit Markdown in GitHub

The editor is optional. Create a file in `_posts/` with today’s date or an earlier date and commit it to `main`:

```markdown
---
layout: post
title: "Your article title"
date: 2026-11-18 00:00:00 +0500
description: "The introduction shown to readers."
seo_title: "Optional search title"
seo_description: "An accurate, unique description of this article."
tags: ["Diplomacy", "Research"]
toc: true
---

Your introduction.

## A section heading

Your analysis and supporting sources.
```

Change the example fields for your article. Optional cover fields are `cover_image`, `cover_alt`, `cover_caption`, `cover_credit`, `cover_width`, `cover_height`, and `cover_srcset`. Set `last_modified_at` to the actual revision time when substantially updating an existing article. Preserve its filename and any explicit `permalink` to preserve its URL.

The existing `_drafts/first-post.md` template is not published by Pages. Files committed to this public repository are still publicly visible on GitHub, including files excluded from the website; private drafts belong in your browser or private backups.
