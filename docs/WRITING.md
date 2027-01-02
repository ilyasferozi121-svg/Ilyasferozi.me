# Write and publish as the administrator

## Sign in

Open **Perspectives** from the portfolio, choose **Sign in** and select **Continue with Google**. As owner, use **My Portfolio → Writing desk** for personal articles on the portfolio. Other administrators write through **My contributions → New submission** and need another editor to approve their work. See [Google administration](ADMIN.md) for setup, permissions, private drafts and security checks. Use **Sign out** when finished, especially on shared devices. The writing desk does not accept personal GitHub tokens.

## Use the writing desk

Choose **New draft** or open a draft from **Publication settings → Library**. Use **Next** and **Back** or select a numbered step to switch pages. Your draft stays open as you move.

1. **Write** your title and article. Open **Full-screen editor** for visual formatting and image uploads.
2. On **Details**, choose a **Primary domain** above **Tags**. Your title and text supply the search preview and article link automatically. You can skip the cover and search settings.
3. **Preview** shows the formatted article. Return to **Write** or **Details** to make changes.
4. **Publish** shows where the article will appear and runs the checks. Choose **Publish article** or **Update article** to queue it. If a field needs attention, the desk opens its page and focuses it.

## Write in full screen

On **Write**, choose **Full-screen editor**. The title, text, images and article details belong to the draft already open in the desk. Press Enter in the title to begin writing.

On a computer, the top row handles saving and preview. The second row formats text and inserts content. The left panel switches between **Outline** and **Insert**. The right panel switches between **Article** and **Block**. Toggle either panel with the buttons at the ends of the toolbar, or choose **Focus** to hide both.

On a phone, the top bar keeps **Done**, Undo, Redo, save status, Preview and **Save** in reach. Tap **Format**, **Insert**, **Sources**, **Outline** or **Article** along the bottom. Tap a second tool to switch panels or use the arrow to return from a submenu.

- Select words for **Bold**, **Italic** or **Link**. Use the paragraph menu or **Format** for headings, lists, quotes and code. Select a heading in **Outline** to jump there.
- Type `/` in an empty paragraph to search for a block. Use the handle beside a block or **Article → Block** on a phone to move, duplicate or remove it. Undo reverses the change.
- Use **Insert → Image** to upload a file, or enter an HTTPS address or site path. Add a description and optional caption and credit. Select a picture in the visual editor to change or remove it. **Owner uploads can become public before you publish the article.**
- Use **Cite** or **Sources** for a footnote at the cursor, a reference at the end of the article or an internal link. **Insert → Table** builds a table from headings and rows. Edit simple tables and footnote definitions as Markdown blocks. **Preview** shows the formatted result. The pen returns to editing.
- Open **Article** to edit the introduction, primary domain and tags. Press Enter or use commas to add tags. Select a tag to remove it. Choose an article image for the cover or open **Details** to upload one. Check the search preview, publication date and table of contents. Existing published URLs and dates stay locked. **Article checks** links to fields or sections needing attention.
- Under **Outline**, use **Find & replace**, **Version history** and **Shortcuts**. In visual mode, Find skips code, links, tables and footnote definitions. Review replacements carefully in Markdown mode. Restoring an earlier version creates a separate draft.
- **Save draft** or Ctrl/Command+S saves immediately. The owner desk also saves locally and syncs to your account. Check the status at the top. The left panel shows word count and reading time. **Done** returns to **Write**. **Article → Continue to details** goes to the next step.

Use **More tools → Edit Markdown** on desktop or **Article → Writing options** on mobile. Drafts with unsupported formatting, such as responsive image attributes or complex footnotes, stay in Markdown so you can edit the original source. Use Ctrl/Command+Shift+F for Find and Escape to leave a tool.

## Article library and drafts

Open your account menu and choose **Publication settings → Library**. As the owner, you can also select **My drafts** while writing. This shortcut keeps your editing step open when you choose **Back to writing**. Other administrators use **Publication settings → Library** for editorial work and **My drafts** for their own submissions.

- **Drafts** lists your work by last save. Search by title and choose **Continue**. The current draft is marked. **New draft** starts a blank article.
- **••• → Version history** lets you save a version or preview earlier text. Each draft holds up to 20 versions. **Restore as a new draft** opens a separate, unpublished copy. **Make a copy** duplicates the current text and details. **Delete draft** asks for confirmation and removes that private draft and its versions from synced devices.
- **Published** loads your articles automatically. Search by title, then choose **Edit** or **Resume edits** to work on a private draft. The **•••** menu opens the live article or its GitHub history. Older HTML articles open for viewing and can be managed from the dashboard.
- **Backups & recovery** contains **Download all drafts**, the file importer and any available recovery copy. Choose a Markdown file or JSON backup, check the titles and confirm the import. New copies appear alongside existing drafts. A link to review guest submissions is also available here.

Before changing devices, choose **Sync now** and wait for **Synced to Google account**. Unsynced changes stay in the original browser. The editor retries pending saves when connectivity returns. For drafts left on the portfolio before the move, use [Recover browser drafts](https://ilyasferozi.me/recover/library/) while your original session is valid. Keep downloaded files private and save original pictures separately.

If another device saved a newer library, choose **Backups & recovery → Download all drafts** before reloading. Reload to see the cloud version. If the versions differed, the same menu offers a separate download for each local recovery copy. Import the JSON file and review the proposed copies to recover your edits.

### How administrator drafts sync

Each saved draft and its history share a private compressed record, split into parts for large drafts. A small index records their order and the last open draft. The first save of an older library moves it from a single compressed archive in one transaction. A failed transaction leaves the old version intact. Close older editor tabs before switching versions. If an older tab reports an unsupported library size, reload the editor to get the current version.

A new device reads the index and all draft parts. On return visits, a browser with matching local drafts normally reads only the index. The editor checks cached content against its recorded digest. Changing one draft writes that draft’s parts and the index. A single library revision prevents one editor from silently overwriting another device’s changes. The existing limits of 100 drafts, 20 versions per draft and 7.2 MB of compressed cloud data still apply. Local browser space can run out sooner. Keep periodic JSON downloads in a private location.

### Update a published article

When you update an article, its repository path, publication date and URL stay fixed even if its title changes. **Update article** sends the loaded file’s exact GitHub blob SHA. If the file changes on GitHub, the publisher stops and preserves your draft. Download your work, then choose **Published → Refresh articles**, open the latest article and reconcile the changes.

Existing frontmatter is preserved when supported. The editor refuses an update when it cannot safely read the original metadata instead of silently discarding it. Such files can still be edited directly in GitHub.

### Delete a published article

1. Open **Library → Published**, find the article and choose **Edit** or **Resume edits**.
2. Go to the **Publish** step and choose **Delete published article**.
3. Check the title and filename in the confirmation panel. Type the exact filename shown.
4. Choose **Delete published article** to queue removal. The publisher checks the loaded file’s SHA and stops if the article changed on GitHub. **Cancel** closes the panel and leaves the article online.

A confirmed deletion removes the article file from `main`. GitHub Pages then rebuilds the Blogs page, homepage previews, related reading, and sitemap without that article. The site can continue to show the old version until deployment finishes. The local writing is retained as a separate recovery draft, and published versions remain recoverable through GitHub history. Deleting an article does not erase repository history or delete image files, which may be used by other articles. **Delete draft** leaves published articles online.

If a response is interrupted or cannot be confirmed, check the `_posts` folder on GitHub before retrying. If a file changed since you opened it, reopen the current article before deciding whether to delete that version.

## Write and format

Choose one primary domain before publishing a new article. The dropdown uses the same list as the contributor desk, managed under **Publication settings → Article subjects**. You can save a draft before choosing. Older articles can keep their original domain, even if it has since been retired, or stay uncategorized if they had none. Personal articles still appear under **My Writing** on the portfolio.

On **Details**, choose today or an earlier date in Pakistan time. The introduction appears to readers and in article listings. Separate tags with commas to help readers find related articles.

On the main desk, use the Markdown toolbar and its **More tools** (•••) menu for headings, emphasis, links, lists, quotations, code, dividers, pictures, tables, citations, and references. Ctrl/Command+B, I, and K format selected text. The internal-link picker offers public pages and published articles.

Select **Markdown help** beside the word count for examples. **Preview** shows supported formatting without running pasted HTML or Liquid. On **Publish**, choose **Check again** to repeat the checks or **Download Markdown** to keep a copy.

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

The published page builds an optional contents list from at least two section headings, provides accessible footnotes and horizontally scrollable tables, and suggests related articles. Use **Details → Show table of contents** to turn it off for short articles.

### Pictures, captions, and covers

Use **Write → Full-screen editor → Insert → Image** to upload a PNG, JPEG, GIF or WebP file up to 3 MB. Describe the image and choose **Upload & insert**. The file can take a moment to appear while GitHub Pages deploys it.

**Images can become public before the article.** Removing an image from the draft leaves its uploaded file in place. Never upload confidential images.

For an existing picture, use **More tools → Picture** on **Write**. Enter an HTTPS image URL or a site path beginning with `/` and add descriptive alternative text. To set an optional cover, open **Details → Cover image**.

- **Choose an image** opens the file picker. You can also drop a picture onto the same area. Review the local preview, then select **Upload cover** to queue the public file. The same file formats and 3 MB limit apply. An unconfirmed file stays in the current tab and is left out of saved drafts.
- **Use article image** lets you reuse a picture from the article and its description. This option appears when your article contains a Markdown picture.
- **Paste image link** accepts an HTTPS address or a site path starting with `/`.

Describe the image for readers who use a screen reader. Open **Caption and credit** to add a visible caption or name the source. **Replace** changes the picture. **Remove** clears the cover and its description, caption and credit from this draft.

To caption a picture in the article, add an emphasized paragraph immediately after the image.

```markdown
![Describe the image](/source-assets/blog/example.jpg)

*Explain the image — Credit: Photographer or source*
```

Some existing images include inline kramdown attributes with dimensions and responsive sources. Keep these attributes on the same line as the image when editing Markdown. The optional cover appears above the article and supplies the social sharing image and listing thumbnail. Without a cover, cards use the first picture in the article or a placeholder.

## Search appearance and publishing

Open **Details → Search preview** to see the article title, introduction and link together. If you skip the introduction, the desk uses an excerpt. Search engines may display different text.

- Choose **Customize search preview** to change the search title or description. The article heading and introduction stay the same. **Reset to automatic** clears both search overrides.
- For a new article, **Edit** changes the link ending. **Use article title** returns to the generated link. Published addresses stay fixed. **Copy** copies the full address, which will work after publication.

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
domain: "International Relations"
tags: ["Diplomacy", "Research"]
toc: true
---

Your introduction.

## A section heading

Your analysis and supporting sources.
```

Change the example fields for your article. Optional cover fields are `cover_image`, `cover_alt`, `cover_caption`, `cover_credit`, `cover_width`, `cover_height`, and `cover_srcset`. Set `last_modified_at` to the actual revision time when substantially updating an existing article. Preserve its filename and any explicit `permalink` to preserve its URL.

The existing `_drafts/first-post.md` template is not published by Pages. Files committed to this public repository are still publicly visible on GitHub, including files excluded from the website; private drafts belong in your browser or private backups.
