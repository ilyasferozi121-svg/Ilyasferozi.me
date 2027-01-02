# Contributor desk

See the [author profile guide](AUTHOR-PROFILES.md) for the multi-section profile editor, professional background and work catalog, visibility controls and public author pages.

Use [Contributor desk](https://perspectives.ilyasferozi.me/contribute/) over HTTPS. Sign in with Google for private drafts, profile requests and article submissions. Approved profiles have homepages at `/authors/<handle>/`. See [Google administration](ADMIN.md) for the owner setup and publisher.

### Write with Google

Open **Perspectives** from the portfolio. Choose **Sign in** in the Perspectives header, then **Continue with Google** and choose a verified account. New sign-ins remember this browser by default. Uncheck **Remember me on this device** on shared devices. After signing in, open your photo menu and choose [Account settings](https://perspectives.ilyasferozi.me/profile/#settings) to change this preference. You can also choose light or dark reading pages for Perspectives in this browser. The writing desk stays light. Choose **Sign out** in the same menu when finished. Use [My profile](https://perspectives.ilyasferozi.me/profile/) to check your application status, drafts, submissions and feedback. Only your approved author page and published articles are public.

Choose **Author application** in the menu or **Complete your profile** on My profile. Add the essentials in **Basics** and **About**, then choose **Review**. The review shows missing details and links back to each field. Extra sections are optional. Select **Save draft** to resume on another device or **Submit for review** to send the current version to the editor. Use **Refresh** to check for feedback. After your profile is approved, choose **New article**. Authors using Google never need a GitHub account, repository or access token.

### Write an article

Choose **New article** or open an editable draft under **Drafts & profile**. Use **Next**, **Back** or the numbered steps to move between pages. Select **Save draft** on any page to save privately before leaving.

1. **Write** your title and article. Choose **Full-screen editor** to add images and format text.
2. **Details** asks for a summary, one primary domain and one to five tags.
3. **Review** shows your formatted article, author name, domain and tags. Select **Submit for review** when ready. If a required field is missing, the desk takes you to that field.

### Write in full screen

On **Write**, open **Full-screen editor**. On a computer, use the top two rows to save, preview and format. Open **Outline** or **Insert** on the left and **Article** or **Block** on the right. Choose **Focus** to hide both panels. On a phone, use the following five buttons above the keyboard.

- **Format** changes text, headings, lists and quotes. Select words to see Bold, Italic and Link. Use **Block** to move, duplicate or remove a paragraph. Undo reverses the edit.
- **Insert** adds images, links, tables, dividers and code. Type `/` in a blank paragraph to search for a block.
- **Sources** adds a reference, a numbered footnote or a link to another article. Use **Preview** to see formatted tables and footnotes. Their rows and definitions are editable Markdown blocks.
- **Outline** jumps to a heading and shows word count, reading time, shortcuts and **Find & replace**.
- **Article** holds the short introduction, primary domain, tags, search preview and **Article checks**. Tap an issue to go to the relevant field or section.

Use the eye icon to preview and the pen to keep writing. **Save** or Ctrl/Command+S saves privately. Wait for **Saved to your account** at the top before leaving. **Done** returns to the same form. **Article → Continue to details** continues the guided submission. Only the final **Submit** step sends your article for review.

Open **More tools → Edit Markdown** on desktop or **Article → Writing options** on mobile. Drafts with complex formatting may open directly in Markdown to preserve the source. Pasting into the visual editor inserts plain text. External images, raw HTML and Liquid directives cannot run in guest articles.

### Add an image to an article

1. Place the cursor where the image belongs. Choose **Insert → Image** in the full-screen editor.
2. Choose a JPG, PNG or WebP file up to 12 MB. Check the preview and write a short image description for screen readers. Add a caption and credit if needed.
3. Choose **Insert image** and **Save draft**. Tap a picture in the visual editor to change the description, replace it or remove it. Use **Undo** to restore a picture you just removed.

The browser compresses a copy to JPEG and strips the original file metadata. Transparent areas become white. When the editor says pictures are stored separately, each article supports up to eight pictures. Only the short Markdown references count toward the 40,000-character text limit. On older installations the pictures still share that limit. In Markdown view, keep each image reference intact. Reviewers can see the image once you submit the article. It becomes public with the approved post.

### Add or change your profile picture

1. Sign in at [Contributor desk](https://perspectives.ilyasferozi.me/contribute/) using the account you used for your profile. Choose **Choose picture** on a new profile, or **Add profile picture** or **Change profile picture** on an existing one.
2. Select your own JPG, PNG or WebP file, up to 12 MB and at least 128 pixels wide and tall. Adjust the zoom and position. **Undo** returns to the picture you had when you opened the form.
3. You can save a draft without a picture. A picture is required to submit a new or updated profile. Select **Submit for review**.
4. Your current picture stays public while the editor reviews your changes. Once approved, the new picture appears in the [author directory](https://ilyasferozi.me/authors/) and on your author page. If a profile is already in review, wait for the editor's decision before submitting another version.

The browser creates a compressed square JPEG from your crop. Only that square is saved with the profile. The public layout displays it inside a circle. Approved photos remain in public Git history after replacement. Profiles without an approved photo show the author’s initial.

### Review and publish

Sign in with an administrator Google account and choose **Review inbox**. Request changes or decline with feedback. **Approve and publish** locks the reviewed version and sends it to the publishing queue. Follow progress in the [editorial dashboard](https://perspectives.ilyasferozi.me/admin/#queue). Contributors cannot approve their own submissions.

### Manage authors

Choose **Authors** to review approved profiles. Suspend a contributor to stop future submissions and approvals while keeping their existing public work. Removing an author closes contributor access. Check whether to retain the associated articles with a fixed author credit before confirming removal. Only the owner can appoint or demote administrators.

### Privacy and recovery

Firebase Authentication handles Google sign-in. Firestore stores drafts, submissions, feedback and approved profiles. Firebase project administrators have access to stored data. Limit project access and protect each administrator account with two-step verification.

Google account email addresses and Firebase user IDs stay out of published files. Approved profile fields, article content and Git history are public. Choose your profile details accordingly. The desk generates a stable handle from the initial name and a short hash. Changing your name keeps the original URL.

Open [My drafts](https://perspectives.ilyasferozi.me/profile/#drafts) with the same Google account you used to write. The website never asks for a personal access token. Earlier encrypted copies stored only in the browser stay on that device and cannot be opened through Google sign-in.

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
