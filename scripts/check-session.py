"""Run with Python Playwright and Chromium against a Jekyll build. All requests stay local."""
import base64
import hashlib
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

root = Path(sys.argv[1] if len(sys.argv) > 1 else "_site").resolve()
publication = (root / "articles/index.html").exists()
portfolio = "https://ilyasferozi.me"
cutover = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 and publication else None
site = "https://perspectives.ilyasferozi.me" if publication else "https://portfolio.test"
# Exercise the shipped session and access modules, with a delayed Google sign-in
# restoration and an approved author. No real identity or database is used.
fixtures = {
    "firebase-app.js": "export function initializeApp() { return {} }",
    "firebase-auth.js": """
        const user = {uid:'author', displayName:'A. Writer', emailVerified:true,
          async getIdTokenResult() { return {signInProvider:localStorage.testProvider || 'google.com'}; }};
        export const browserSessionPersistence=sessionStorage, browserLocalPersistence=localStorage;
        export const browserPopupRedirectResolver={};
        export function initializeAuth(app,options) {
          const {persistence}=options;
          window.testEagerPopupResolver=Boolean(options.popupRedirectResolver);
          return {persistence, currentUser:persistence.signedIn ? user : null,
            authStateReady:()=>new Promise(resolve=>setTimeout(resolve,250))};
        }
        export class GoogleAuthProvider { setCustomParameters(){} }
        export async function signInWithPopup(auth) {
          localStorage.popups=Number(localStorage.popups||0)+1;
          auth.persistence.signedIn='yes';
          auth.currentUser=user;
          return {user};
        }
        export function onAuthStateChanged(auth,callback) { callback(auth.currentUser); return ()=>{}; }
        export async function setPersistence(auth,next) {
          if (window.testFailPersistence) throw new Error('Storage unavailable');
          auth.persistence.removeItem('signedIn');
          if (auth.currentUser) next.signedIn='yes';
          auth.persistence=next;
        }
        export async function signOut(auth) { auth.persistence.removeItem('signedIn'); auth.currentUser=null; }
    """,
    "firebase-firestore-lite.js": """
        export const getFirestore=()=>({});
        const library=new Map();
        export const doc=(db,collection,id,subcollection,part)=>subcollection ? subcollection+'/'+part :
          (collection==='deskCheck' || collection==='deskSystem' ? id : collection);
        export const getCount=async()=>({data:()=>({count:0})});
        export const collection=(db,name)=>name, query=name=>name, where=()=>{}, limit=()=>{}, orderBy=()=>{};
        export const documentId=()=>'__name__',startAfter=()=>{};
        export async function getDocs(name) {
          (window.testLists ??= []).push(name);
          if (window.testPeer && ['deskAccounts','deskProfiles'].includes(name)) {
            const data = name==='deskAccounts' ? {name:'Sara Khan',role:'member',blocked:false} :
              {handle:'sara',sha:'a'.repeat(40),data:{name:'Sara Khan',headline:'Writer',bio:'Field notes'}};
            return {docs:[{id:'peer',data:()=>data}]};
          }
          return {docs:[]};
        }
        export const serverTimestamp=()=>0, Bytes={fromUint8Array:bytes=>bytes};
        export const Timestamp={now:()=>0};
        export async function setDoc(ref,value) {
          if (ref !== 'deskSubmissions') throw new Error('Unexpected test write');
          if (window.testHoldSubmissionSave) await new Promise(resolve=>{
            // Signal the test via DOM attributes so polling works under the desk's CSP.
            document.documentElement.dataset.testSavePending='true';
            window.testResolveSubmissionSave=()=>{
              delete document.documentElement.dataset.testSavePending;
              window.testHoldSubmissionSave=false;
              resolve();
            };
          });
          window.testSubmissions ??= [];
          window.testSubmissions.push(value);
          document.documentElement.dataset.testSubmissions=window.testSubmissions.length;
        }
        export function writeBatch() {
          const writes = new Map();
          return {
            set:(ref,value)=>writes.set(ref,value),
            async commit() {
              if (writes.has('media/current') && writes.has('deskSubmissions')) {
                window.testArticleWrite = Object.fromEntries(writes);
                return;
              }
              const job = writes.get('deskJobs');
              if (writes.has('settings') || job?.kind === 'domains') {
                if (window.testSettingsFailure) throw new Error('Offline');
                if (window.testHoldSettings) await new Promise(resolve => {
                  window.testFinishSettings = resolve;
                });
                window.testPublicationWrite = Object.fromEntries(writes);
                return;
              }
              if (job?.kind !== 'picture' || job.payload.count < 1 || job.payload.count > 11 ||
                  writes.size !== job.payload.count + 1)
                throw new Error('Expected a picture job and its parts');
              for (let i=0; i<job.payload.count; i++) {
                if (!writes.get('parts/' + i)?.content) throw new Error('Missing picture data');
              }
              window.testPictures ??= [];
              window.testPictures.push(job.payload.path);
            }
          };
        }
        export const runTransaction=async(db,fn)=>fn({
          get:ref=>getDoc(ref), set:(ref,value)=>library.set(ref,value), delete:ref=>library.delete(ref)
        });
        export async function getDoc(collection) {
          if (collection === 'articleMedia' && !window.enableTestMedia) throw {code:'permission-denied'};
          if (collection.startsWith('library/')) return {data:()=>library.get(collection)};
          if (collection==='settings' && window.testSettingsFailure) throw new Error('Offline');
          if (collection==='forbidden') throw {code:'permission-denied'};
          if (collection==='publisher') return {data:()=>({ready:true,...window.testPublisher})};
          if (localStorage.offline) throw new Error('Offline');
          const docs={deskAccounts:{role:localStorage.role||'member',email:'author@example.org'},
                      deskProfiles:localStorage.applicant ? null : {handle:'writer',data:{name:'A. Writer'}}};
          return {data:()=>docs[collection], exists:()=>docs[collection]!=null};
        }
    """,
}


def serve(route):
    url = urlsplit(route.request.url)
    if url.hostname == "www.gstatic.com" and Path(url.path).name in fixtures:
        return route.fulfill(body=fixtures[Path(url.path).name], content_type="text/javascript",
                             headers={"Access-Control-Allow-Origin": "*"})
    source = root if url.hostname == urlsplit(site).hostname else cutover if url.hostname == urlsplit(portfolio).hostname else None
    if source:
        file = (source / url.path.lstrip("/")).resolve()
        if file.is_dir():
            file = file / "index.html"
        if file.is_relative_to(source) and file.is_file():
            return route.fulfill(path=file)
    route.abort()


def open_account_menu(page):
    panel = page.locator("#account-panel")
    expect(panel).to_have_count(1)
    expect(page.locator(".account-toggle")).to_have_count(1)
    if panel.get_attribute("open") is None:
        expect(panel).to_be_hidden()
        page.locator(".account-toggle").click()
    expect(panel).to_be_visible()
    return panel


def reveal_account_item(item):
    # Expand groups through their visible controls before selecting an item.
    groups = item.locator("xpath=ancestor::div[preceding-sibling::*[1][contains(@class, 'account-group-toggle')]]")
    for group in groups.all():
        toggle = group.locator("xpath=preceding-sibling::*[1]")
        if toggle.get_attribute("aria-expanded") == "false":
            toggle.click()


def open_account_link(page, label):
    panel = open_account_menu(page)
    item = panel.get_by_role("link", name=label, exact=True, include_hidden=True)
    reveal_account_item(item)
    item.click()
    expect(panel).to_be_hidden()


def select_account_section(page, section):
    panel = open_account_menu(page)
    item = panel.locator('[data-settings-id="' + section + '"]')
    expect(item).to_have_count(1)
    reveal_account_item(item)
    item.click()
    expect(panel).to_be_hidden()


def sign_out(page):
    expect(page.locator("main [data-sign-out]")).to_have_count(0)
    panel = open_account_menu(page)
    panel.locator("[data-sign-out]").click()


def check_article_media(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce",
                                  service_workers="block")
    context.route("**/*", serve)
    context.add_init_script("window.enableTestMedia = true")
    page = context.new_page()
    page.goto(site + "/profile/")
    page.locator("#profile-google").click()
    expect(page.locator("#private-profile")).to_be_visible()
    page.goto(site + "/contribute/#new")
    body = page.locator("#desk-work textarea[name=body]")
    body.fill("A long article. " * 2400)
    page.get_by_role("button", name="Full-screen editor").click()
    room = page.locator(".writing-room[open]")
    room.locator(".room-bottom [data-action=insert]").click()
    room.locator(".room-insert [data-action=image]").click()
    image = room.locator(".room-image")
    image.locator("input[type=file]").set_input_files(root / "assets/perspectives/coast.webp")
    image.locator("input[name=description]").fill("The coast")
    image.locator("button[type=submit]").click()
    expect(body).to_have_value(re.compile("#picture-"))
    room.locator(".room-header [data-action=save]").click()
    page.wait_for_function("!!window.testArticleWrite")
    write = page.evaluate("testArticleWrite")
    assert write["deskSubmissions"]["data"]["mediaVersion"] == write["media/current"]["version"]
    assert "data:image" not in write["deskSubmissions"]["data"]["body"]
    assert "data:image/jpeg" in write["media/current"]["photos"]
    context.close()
    print("Passed separate article picture storage with a near-limit text draft.")


def check_personal_settings(browser):
    """A new account can reach settings directly, make changes and recover from failures."""
    context = browser.new_context(viewport={"width": 390, "height": 844},
                                  reduced_motion="reduce", service_workers="block")
    context.route("**/*", serve)
    page = context.new_page()
    page.goto(site + "/profile/#settings")
    expect(page.locator("#welcome-heading")).to_have_text("Account settings")
    page.evaluate("localStorage.applicant='yes'")
    page.locator("#profile-google").click()
    expect(page.locator("#settings-heading")).to_be_focused()
    expect(page.locator("#profile-home")).to_be_hidden()
    assert page.evaluate("!window.testLists?.length")
    expect(page.locator("#account-settings a[href='/contribute/#profile']")).to_be_visible()
    expect(page.locator("a[href='/admin/#settings']")).to_have_count(0)
    expect(page.locator("#settings-role")).to_have_text("Applicant")
    switch = page.get_by_role("switch", name="Remember me on this device")
    for width in [320, 390, 768, 1024, 1440]:
        page.set_viewport_size({"width": width, "height": 710})
        expect(switch).to_be_in_viewport(ratio=1)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width

    page.evaluate("window.testFailPersistence=true")
    switch.press("Space")
    expect(page.locator("#profile-duration")).to_contain_text("Could not change")
    expect(switch).to_be_checked()
    expect(switch).to_be_focused()
    page.evaluate("window.testFailPersistence=false")
    switch.press("Space")
    expect(page.locator("#profile-duration")).to_contain_text("this tab only")
    expect(switch).not_to_be_checked()
    switch.press("Space")
    expect(page.locator("#profile-duration")).to_contain_text("saved on this device")

    light = page.get_by_role("radio", name="Light")
    dark = page.get_by_role("radio", name="Dark")
    page.evaluate("""() => {
        const save = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
          if (key === 'ilyas.appearance') throw new Error('Storage unavailable');
          return save.call(this, key, value);
        };
        window.restoreSave = () => { Storage.prototype.setItem = save; };
    }""")
    dark.click()
    expect(page.locator("#appearance-status")).to_contain_text("Could not save")
    expect(light).to_be_checked()
    page.evaluate("window.restoreSave()")
    light.press("ArrowRight")
    expect(dark).to_be_checked()
    expect(page.locator("#appearance-status")).to_contain_text("Dark appearance saved")
    page.reload()
    expect(dark).to_be_checked()
    assert page.evaluate("!document.documentElement.dataset.appearance")
    reader = context.new_page()
    reader.goto(site + ("/" if publication else "/perspectives/"))
    expect(reader.locator("html")).to_have_attribute("data-appearance", "dark")
    reader.locator(".theme-switch").first.click()
    expect(light).to_be_checked()
    reader.close()

    page.locator(".settings-back").click()
    expect(page.locator(".profile-settings-link")).to_be_visible()
    open_account_link(page, "Account settings")
    expect(page.locator("#settings-heading")).to_be_focused()
    page.go_back()
    expect(page.locator(".profile-settings-link")).to_be_focused()
    page.locator(".profile-settings-link").click()
    expect(page.locator("#settings-heading")).to_be_focused()
    context.close()
    print("Passed applicant settings, sign-in duration, storage failures, reading appearance and keyboard navigation.")


def check_publication_settings(browser):
    """Exercise the two independent publication forms as a non-owner editor."""
    context = browser.new_context(viewport={"width": 390, "height": 844},
                                  reduced_motion="reduce", service_workers="block")
    context.route("**/*", serve)
    page = context.new_page()
    page.goto(site + "/profile/")
    page.evaluate("localStorage.role='admin'")
    page.locator("#profile-google").click()
    expect(page.locator("#private-profile")).to_be_visible()
    open_account_link(page, "Editorial dashboard")
    expect(page.locator("#workspace .metrics")).to_be_visible()
    assert page.evaluate("testLists.every(name=>name==='deskJobs')")
    page.evaluate("window.testPublisher={failures:2, oldestPendingMinutes:61, saturated:true}")
    page.get_by_role("link", name="View queue", exact=True).click()
    alert = page.locator(".publishing-notice")
    expect(alert).to_contain_text("2 consecutive publishing checks failed")
    expect(alert).to_contain_text("61 minutes")
    expect(alert).to_contain_text("batch limit")
    page.evaluate("window.testSettingsFailure=true")
    select_account_section(page, "settings")
    expect(page.locator("#heading")).to_have_text("Publication settings")
    expect(page.locator(".publication-advanced")).to_have_count(0)

    submissions = page.locator("#submission-settings")
    applications = submissions.locator("input[name=applications]")
    save = submissions.get_by_role("button", name="Save submission settings")
    feedback = submissions.locator(".settings-feedback")
    expect(feedback).to_contain_text("Could not load")
    expect(applications).to_be_disabled()
    page.evaluate("window.testSettingsFailure=false")
    submissions.get_by_role("button", name="Try loading again").click()
    expect(applications).to_be_checked()
    applications.uncheck()
    expect(submissions.locator(".settings-state")).to_have_text("Unsaved changes")
    library = page.locator("#workspace").get_by_role("link", name="Library", exact=True)
    page.once("dialog", lambda dialog: dialog.dismiss())
    library.click()
    expect(page).to_have_url(site + "/admin/#settings")
    expect(applications).not_to_be_checked()
    submissions.get_by_role("button", name="Undo changes").click()
    expect(applications).to_be_checked()
    expect(save).to_be_disabled()

    applications.uncheck()
    page.evaluate("window.testSettingsFailure=true")
    save.click()
    expect(feedback).to_contain_text("Could not save")
    expect(applications).not_to_be_checked()
    page.evaluate("window.testSettingsFailure=false; window.testHoldSettings=true")
    save.click()
    expect(save).to_be_disabled()
    library.click()
    expect(feedback).to_contain_text("Please wait")
    page.evaluate("window.testHoldSettings=false; window.testFinishSettings()")
    expect(feedback).to_contain_text("Submission settings saved")
    assert page.evaluate("!testPublicationWrite.settings.applications && testPublicationWrite.settings.articles")

    editor = page.locator(".settings-subject-editor")
    editor.locator("summary").click()
    subjects = editor.locator("textarea")
    published = subjects.input_value()
    queue = editor.get_by_role("button", name="Queue subject changes")
    subjects.fill("")
    queue.click()
    expect(subjects).to_have_attribute("aria-invalid", "true")
    expect(subjects).to_be_focused()
    editor.get_by_role("button", name="Undo changes").click()
    expect(subjects).to_have_value(published)
    subjects.fill(published + "\nField reports")
    page.evaluate("window.testSettingsFailure=true")
    queue.click()
    message = page.locator("#subject-settings-feedback")
    expect(message).to_contain_text("Could not queue")
    expect(subjects).to_have_value(published + "\nField reports")
    page.evaluate("window.testSettingsFailure=false")
    queue.click()
    expect(message).to_contain_text("not live yet")
    expect(queue).to_be_disabled()
    assert page.evaluate("testPublicationWrite.deskJobs.payload.domains.at(-1) === 'Field reports'")
    expect(page.locator(".settings-subject-list")).not_to_contain_text("Field reports")
    context.close()
    print("Passed publication settings, undo, navigation guards, read/write retries and queued subject changes.")


def check_session_loading(browser):
    """Keep article tools and database initialization out of anonymous sign-in."""
    context = browser.new_context(viewport={"width": 360, "height": 780})
    context.route("**/*", serve)
    page = context.new_page()
    requested = []
    page.on("request", lambda request: requested.append(urlsplit(request.url).path))
    page.goto(site + "/profile/")
    expect(page.locator("#profile-google")).to_be_enabled()
    page.set_viewport_size({"width": 320, "height": 568})
    expect(page.locator("#profile-google")).to_be_in_viewport(ratio=1)
    assert any(path.endswith("/firebase-auth.js") for path in requested)
    assert not any(path.endswith("/firebase-firestore-lite.js") for path in requested)
    assert not any("/assets/js/writing/" in path or path.endswith("/contributor-data.js") for path in requested)
    assert page.evaluate("window.testEagerPopupResolver === false")
    page.locator("#profile-google").click()
    expect(page.locator("#private-profile")).to_be_visible()
    assert any(path.endswith("/firebase-firestore-lite.js") for path in requested)
    # Substitute a long public byline in this browser only, before the reload.
    name = page.locator(".profile-identity h1")
    name.evaluate("el => el.textContent = 'LongByline'.repeat(7)")
    for width in [320, 768, 1024, 1440]:
        page.set_viewport_size({"width": width, "height": 850})
        assert name.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), width
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    page.set_viewport_size({"width": 360, "height": 780})
    # Missing application hints are not proof of logout. Firebase still restores
    # a valid session and checks its provider and fresh account permissions.
    page.evaluate("localStorage.removeItem('ilyas.account.active');sessionStorage.removeItem('ilyas.account.active')")
    page.reload()
    expect(page.locator("#private-profile")).to_be_visible()
    context.close()

    context = browser.new_context(viewport={"width": 360, "height": 780})
    context.route("**/*", serve)
    page = context.new_page()
    requested = []
    page.on("request", lambda request: requested.append(urlsplit(request.url).path))
    home = "/" if publication else "/perspectives/"
    page.goto(site + home)
    expect(page.locator(".account-enter")).to_be_visible()
    assert not any("/firebasejs/" in path for path in requested)
    page.evaluate("localStorage.signedIn='yes';localStorage['ilyas.account.active']='1'")
    requested.clear()
    page.reload()
    expect(page.locator(".account-toggle")).to_be_visible()
    assert not any("/assets/js/writing/" in path or path.endswith(("/contributor-data.js", "/author-profile-data.js")) for path in requested)
    page.evaluate("delete localStorage.signedIn")
    page.reload()
    expect(page.locator(".account-enter")).to_be_visible()
    expect(page.locator(".account-toggle")).to_be_hidden()
    assert page.evaluate("!localStorage['ilyas.account.active']")
    context.close()
    print("Passed anonymous sign-in loading, missing-hint recovery, remembered public restoration and untrusted hints.")


def check_owner_source(page, body):
    # Kramdown attributes trigger the lossless source fallback. The writer
    # can still preview the table and footnote without rewriting the source.
    original = body.input_value()
    advanced = ("## Harbour\n{: .custom}\n\nA survey[^1].\n\n| Port | Boats |\n| --- | --- |\n"
                "| Pasni | 4 |\n\n[^1]: Field interviews.")
    body.fill(advanced)
    page.locator("#open-writing-room").click()
    room = page.locator(".writing-room[open]")
    expect(room.locator(".room-source")).to_be_visible()
    expect(room.locator(".room-source")).to_have_value(advanced)
    room.locator(".room-header [data-action=preview]").click()
    expect(room.locator(".room-reader table td")).to_have_text(["Pasni", "4"])
    expect(room.locator(".room-reader .footnotes")).to_contain_text("Field interviews.")
    page.keyboard.press("Escape")
    room.locator(".room-header [data-action=done]").click()
    expect(room).to_be_hidden()
    expect(body).to_have_value(advanced)
    body.fill(original)


def check_writing_room(page, body, *, owner):
    """Exercise both roles against the same draft as it moves between layouts."""
    room = page.locator(".writing-room[open]")
    header = room.locator(".room-header")
    bottom = room.locator(".room-bottom")
    left, right = room.locator(".room-left"), room.locator(".room-right")
    doc = room.locator(".room-document .ProseMirror")
    setup = room.locator(".room-setup")
    viewport = page.viewport_size
    original = body.input_value()
    expect(doc.locator("strong")).to_have_text("field note")
    for width, height in [(320, 710), (390, 420)]:
        # A shorter viewport models the visible height above the phone keyboard.
        page.set_viewport_size({"width": width, "height": height})
        expect(room.locator(".room-bar")).to_be_hidden()
        expect(header.locator("button:visible")).to_have_count(5)
        expect(bottom.locator("button")).to_have_count(5)
        for button in header.locator("button:visible").all() + bottom.locator("button").all():
            expect(button).to_be_in_viewport(ratio=1)
            box = button.bounding_box()
            assert min(box["width"], box["height"]) >= 44, (width, button.inner_text(), box)
        assert room.evaluate("el => el.scrollWidth <= el.clientWidth")

    # Use an actual editor transaction, then check the same heading in the
    # article outline, preview, desktop editor and underlying Markdown field.
    doc.press("Control+Home")
    bottom.locator("[data-action=insert]").click()
    bottom.locator("[data-action=format]").click()
    expect(bottom.locator("[aria-pressed=true]")).to_have_attribute("data-action", "format")
    expect(setup.locator("[data-action=back]")).to_be_hidden()
    setup.locator("[data-command=heading]").click()
    expect(doc.locator("h2")).to_contain_text("field note")
    expect(body).to_have_value("## " + original)
    bottom.locator("[data-action=outline]").click()
    room.locator(".room-outline button:visible", has_text="field note").click()
    header.locator("[data-action=preview]").click()
    expect(room.locator(".room-reader h2 strong")).to_have_text("field note")
    expect(bottom).to_be_hidden()
    page.keyboard.press("Escape")
    expect(doc).to_be_visible()

    page.set_viewport_size({"width": 1280, "height": 850})
    expect(bottom).to_be_hidden()
    expect(room.locator(".room-bar")).to_be_visible()
    expect(room.locator(".room-tools select")).to_have_value("heading")
    expect(left).to_be_visible()
    expect(right).to_be_visible()
    expect(left.locator(".room-outline")).to_contain_text("field note")
    assert left.locator(".room-tabs").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    header.locator("[data-action=focus]").click()
    expect(left).to_be_hidden()
    expect(right).to_be_hidden()
    header.locator("[data-action=focus]").click()
    expect(right).to_be_visible()
    doc.press("Control+z")
    expect(body).to_have_value(original)
    expect(left.locator(".room-outline")).not_to_contain_text("field note")

    if owner:
        right.locator("[data-action=block]").click()
        right.locator("[data-command=copy]").click()
        expect(doc.locator("strong")).to_have_count(2)
        left.locator("[data-action=find]").click()
        setup.locator("input[name=query]").fill("field note")
        setup.locator("input[name=replacement]").fill("interview")
        page.once("dialog", lambda dialog: dialog.dismiss())
        setup.locator("[data-find=all]").click()
        expect(doc.locator("strong")).to_have_text(["field note", "field note"])
        page.once("dialog", lambda dialog: dialog.accept())
        setup.locator("[data-find=all]").click()
        expect(doc.locator("strong")).to_have_text(["interview", "interview"])
        if setup.is_visible():
            page.keyboard.press("Escape")
        # Undo the whole replace operation, then undo duplication separately.
        doc.press("Control+z")
        expect(doc.locator("strong")).to_have_text(["field note", "field note"])
        doc.press("Control+z")
        expect(body).to_have_value(original)
        right.locator("[data-action=details]").click()

    left.locator("[data-action=insert]").click()
    insert = left.locator(".room-insert")
    insert.locator("input[type=search]").fill("image")
    expect(insert.locator("[data-action=table]")).to_be_hidden()
    insert.locator("input[type=search]").clear()
    insert.locator("[data-action=image]").click()
    image = room.locator(".room-image")
    expect(image.locator("input[type=file]")).to_be_visible()
    expect(image.locator("input[name=url]")).to_be_visible(visible=owner)
    page.keyboard.press("Escape")
    expect(image).to_be_hidden()
    expect(doc).to_be_focused()
    expect(body).to_have_value(original)
    assert not page.evaluate("window.testPictures")

    # Opening a dialog should preserve the current text selection. A rejected
    # address leaves the selection intact for correction without another edit.
    doc.press("Control+Home")
    doc.press("Shift+ArrowRight")
    doc.press("Control+k")
    link = room.locator(".room-link")
    expect(link.locator("input[name=label]")).to_have_value("A")
    href = link.locator("input[name=href]")
    href.fill("javascript:invalid")
    link.locator("button[type=submit]").click()
    expect(link).to_be_visible()
    expect(body).to_have_value(original)
    href.fill("https://example.org/notes")
    link.locator("button[type=submit]").click()
    expect(doc.locator("a[href='https://example.org/notes']")).to_have_text("A")
    doc.press("Control+z")
    expect(body).to_have_value(original)

    page.set_viewport_size(viewport)
    bottom.locator("[data-action=sources]").click()
    setup.locator("[data-action=reference]").click()
    expect(setup.locator("[name=title]")).to_be_visible()
    setup.locator("[data-action=back]").click()
    expect(setup.locator("[data-action=footnote]")).to_be_visible()
    page.keyboard.press("Escape")
    expect(setup).to_be_hidden()
    expect(doc).to_be_focused()
    expect(room.locator(".room-details [data-field=date]")).to_have_count(int(owner))
    expect(room.locator(".room-details [data-field=seo_title]")).to_have_count(int(owner))
    return room


def check_contributor_tools(page, room, body):
    bottom = room.locator(".room-bottom")
    setup = room.locator(".room-setup")
    doc = room.locator(".room-document .ProseMirror")
    doc.press("Control+End")
    bottom.locator("[data-action=sources]").click()
    setup.locator("[data-action=footnote]").click()
    setup.locator("input[name=title]").fill("Field interviews")
    setup.locator("input[name=url]").fill("https://example.org/notes")
    setup.locator("button[type=submit]").click()
    expect(body).to_have_value(re.compile(r"\[\^[^\]]+\]:.*Field interviews"))
    doc.press("Control+Home")
    bottom.locator("[data-action=insert]").click()
    room.locator(".room-insert [data-action=table]").click()
    setup.locator("input[name=columns]").fill("2")
    setup.locator("input[name=rows]").fill("2")
    cells = setup.locator("[data-cell]")
    values = ["Port", "Boats", "Pasni", "4", "Gwadar", "6"]
    expect(cells).to_have_count(len(values))
    for i, value in enumerate(values):
        cells.nth(i).fill(value)
    setup.locator("button[type=submit]").click()

    # Markdown search must leave the private #picture-UUID reference intact.
    bottom.locator("[data-action=details]").click()
    room.locator(".room-details [data-action=more]").click()
    setup.locator("[data-action=source]").click()
    source = room.locator(".room-source")
    source.fill(source.input_value() + "\n\nSee the picture below.")
    source.press("Control+End")
    bottom.locator("[data-action=insert]").click()
    room.locator(".room-insert [data-action=image]").click()
    image = room.locator(".room-image")
    image.locator("input[type=file]").set_input_files(root / "assets/perspectives/coast.webp")
    image.locator("input[name=description]").fill("The coastline")
    expect(image.locator("button[type=submit]")).to_be_enabled()
    jpeg = image.locator(".room-image-choice img").get_attribute("src")
    assert jpeg.startswith("data:image/jpeg;base64,")
    image.locator("button[type=submit]").click()
    before = source.input_value()
    reference, = re.findall(r"#picture-[a-f0-9-]{36}", before)
    source.press("Control+Shift+f")
    setup.locator("input[name=query]").fill("picture")
    setup.locator("input[name=replacement]").fill("photo")
    page.once("dialog", lambda dialog: dialog.accept())
    setup.locator("[data-find=all]").click()
    expect(source).to_have_value(before.replace("the picture", "the photo"))
    page.keyboard.press("Escape")
    packed = source.input_value().strip().replace(reference, jpeg)
    header = room.locator(".room-header")
    header.locator("[data-action=preview]").click()
    expect(room.locator('.room-reader img[alt="The coastline"]')).to_have_attribute("src", jpeg)
    expect(room.locator(".room-reader table th")).to_have_text(["Port", "Boats"])
    expect(room.locator(".room-reader table td")).to_have_text(values[2:])
    expect(room.locator(".room-reader .footnotes")).to_contain_text("Field interviews")
    header.locator("[data-action=preview]").click()
    header.locator("[data-action=save]").click()
    expect(page.locator("html")).to_have_attribute("data-test-submissions", "2")
    saved = page.evaluate("testSubmissions[1]")
    assert saved["status"] == "draft" and saved["data"]["body"] == packed
    return body.input_value(), packed


def check_details(page, step, advance):
    cover = page.locator("#post-cover")
    alt = page.locator("#post-cover-alt")
    preview = page.locator("#cover-preview")
    toggle = page.locator("#cover-settings > summary")
    toc = page.locator("#post-toc")
    expect(toc).to_be_checked()
    expect(toc).to_be_visible()

    def invalid(field):
        toggle.click()
        expect(field).to_be_hidden()
        page.locator(".writing-step", has_text="Publish").press("Space")
        step("Publish")
        page.locator("#publish-post").click()
        step("Details")
        expect(field).to_be_focused()
        assert not field.evaluate("el => el.validity.valid")

    # Publishing must reveal the right input even when its panel is closed.
    toggle.click()
    page.locator("#cover-link").click()
    cover.fill("invalid-image-url")
    invalid(cover)
    cover.fill(site + "/assets/perspectives/coast.webp")
    expect(preview).to_be_visible()
    invalid(alt)
    alt.fill("The coast at sunrise")
    page.locator("#cover-replace").click()
    page.locator("#cover-link").click()
    cover.fill("/assets/perspectives/coast.webp")
    expect(alt).to_have_value("")
    page.locator("#cover-cancel").click()
    expect(alt).to_have_value("The coast at sunrise")
    expect(cover).to_have_value(site + "/assets/perspectives/coast.webp")
    page.locator("#cover-remove").click()
    expect(cover).to_have_value("")
    expect(alt).to_have_value("")
    expect(preview).to_be_hidden()

    # Only explicit confirmation queues an upload. Decode the bundled images
    # locally, first through the file picker, then through drag and drop.
    cover_file = page.locator("#cover-file")
    cover_file.set_input_files(dict(name="bad.txt", mimeType="text/plain", buffer=b"invalid"))
    expect(page.locator("#cover-status")).to_contain_text("3 MB")
    expect(page.locator("#cover-upload")).to_be_hidden()
    cover_file.set_input_files(root / "source-assets/portrait/mohammad-ilyas-profile-96.webp")
    expect(page.locator("#cover-warning")).to_be_visible()
    expect(preview).to_have_attribute("src", re.compile("^blob:"))
    page.locator(".writing-step", has_text="Publish").click()
    page.locator("#publish-post").click()
    step("Details")
    expect(page.locator("#cover-upload")).to_be_focused()
    page.locator("#cover-discard").click()
    expect(cover).to_have_value("")
    page.locator("#cover-drop").evaluate("""async button => {
        const response = await fetch('/assets/perspectives/coast.webp');
        const transfer = new DataTransfer();
        transfer.items.add(new File([await response.blob()], 'coast.webp', {type:'image/webp'}));
        button.dispatchEvent(new DragEvent('drop', {dataTransfer:transfer, bubbles:true}));
    }""")
    assert page.evaluate("!window.testPictures")
    page.locator("#cover-upload").click()
    expect(cover).to_have_value(re.compile(r"^/source-assets/blog/.+\.webp$"), timeout=10000)
    uploads = page.evaluate("window.testPictures")
    assert uploads[0] == cover.input_value().lstrip("/") and len(uploads) > 1
    sources = page.locator('input[name=cover_srcset]').input_value()
    assert all(path in sources for path in uploads)
    assert int(page.locator('input[name=cover_width]').input_value()) > 0
    page.locator("#cover-replace").click()
    page.locator("#cover-article").click()
    choices = page.locator("#cover-choices button")
    expect(choices).to_have_count(1)
    # Re-entering Write and changing the body must invalidate old thumbnails.
    page.locator(".writing-back:visible").click()
    body = page.locator("#post-body")
    saved = body.input_value()
    body.fill("No picture here.")
    advance("Details")
    expect(choices).to_have_count(0)
    expect(page.locator("#cover-article")).to_be_hidden()
    page.locator(".writing-back:visible").click()
    body.fill(saved)
    advance("Details")
    page.locator("#cover-article").click()
    choices.click()
    expect(cover).to_have_value("/assets/perspectives/coast.webp")
    expect(alt).to_have_value("Waves on the shore")
    expect(page.locator('input[name=cover_width]')).to_have_value("")
    expect(page.locator('input[name=cover_srcset]')).to_have_value("")
    expect(preview).to_be_visible()
    page.locator("#cover-notes > summary").click()
    page.locator("#post-cover-caption").fill("The fishing village")
    page.locator("#post-cover-credit").fill("A. Writer")
    advance("Preview")
    expect(page.locator("#preview-cover-image")).to_have_attribute("alt", "Waves on the shore")
    expect(page.locator("#preview-cover-caption")).to_contain_text("The fishing village")
    expect(page.locator("#preview-cover-caption")).to_contain_text("A. Writer")
    expect(page.locator(".preview-toc a")).to_have_text(["Harbour", "Estuary"])
    page.locator(".writing-back:visible").click()
    step("Details")
    toc.uncheck()

    # Automatic text uses the introduction or a plain-text excerpt. Search
    # overrides must not change the title and introduction readers see.
    page.locator("#seo-settings > summary").click()
    state = page.locator("#search-state")
    url = page.locator("#search-url")
    title = page.locator("#search-title")
    description = page.locator("#search-description")
    summary = page.locator("#post-summary")
    intro = summary.input_value()
    expect(state).to_have_text("Automatic")
    expect(title).to_contain_text("Coastal perspectives")
    expect(description).to_have_text(intro)
    summary.clear()
    expect(description).to_contain_text("A field note from the coast.")
    expect(description).not_to_contain_text("![")
    page.locator("#search-customize").click()
    page.locator("#post-seo-title").fill("Life by the sea")
    page.locator("#post-seo-description").fill("A study of the shoreline.")
    summary.fill(intro)
    expect(state).to_have_text("Custom")
    expect(title).to_contain_text("Life by the sea")
    expect(description).to_have_text("A study of the shoreline.")
    page.locator("#search-reset").click()
    expect(state).to_have_text("Automatic")
    expect(title).to_contain_text("Coastal perspectives")
    expect(description).to_have_text(intro)
    page.locator("#search-customize").click()
    page.locator("#post-seo-title").fill("Life by the sea")

    generated = portfolio + "/blogs/coastal-perspectives/"
    expect(url).to_have_text(generated)
    page.locator("#link-edit").click()
    slug = page.locator("#post-slug")
    slug.fill("Coast and Water")
    slug.blur()
    expect(slug).to_have_value("coast-and-water")
    expect(url).to_have_text(portfolio + "/blogs/coast-and-water/")
    page.evaluate("""Object.defineProperty(navigator,'clipboard',{value:{
        writeText:async text=>{window.copiedLink=text}
    }})""")
    page.locator("#link-copy").click()
    expect(page.locator("#link-status")).to_contain_text(re.compile("copied", re.I))
    assert page.evaluate("window.copiedLink") == url.inner_text()
    page.locator("#link-reset").click()
    expect(url).to_have_text(generated)
    for width in [320, 390, 768, 1280]:
        page.set_viewport_size({"width": width, "height": 710})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    page.set_viewport_size({"width": 320, "height": 710})
    advance("Preview")
    expect(page.locator(".preview-toc")).to_have_count(0)
    expect(page.locator("#preview-title")).to_have_text("Coastal perspectives")
    expect(page.locator("#preview-summary")).to_have_text(intro)
    advance("Publish")
    with page.expect_download() as download:
        page.locator("#download-post").click()
    markdown = download.value.path().read_text()
    for field in ['cover_image: "/assets/perspectives/coast.webp"', 'cover_alt: "Waves on the shore"',
                  'seo_title: "Life by the sea"', 'slug: "coastal-perspectives"', 'toc: false']:
        assert field in markdown, field
    assert "seo_description:" not in markdown and "/source-assets/blog/" not in markdown
    print("Passed cover upload, selection, validation, search settings, article links, contents and export.")


def check_peer_profile(page, signed_in_name):
    # Editing another author's profile must keep the signed-in identity,
    # dashboard destinations, draft values and discard guard in one menu.
    page.evaluate("window.testPeer = true")
    select_account_section(page, "authors")
    edit = page.get_by_role("button", name="Edit", exact=True)
    edit.click()
    name = page.locator('.author-profile-editor input[name=name]')
    name.fill("Private revision")
    panel = open_account_menu(page)
    expect(panel.locator(".account-menu-name")).to_have_text(signed_in_name)
    expect(panel.locator(".account-group-toggle").first).to_have_text("Editing Sara Khan")
    expect(panel.locator('[data-settings-id="basics"]')).to_have_attribute("aria-current", "page")
    expect(panel.locator('[data-settings-id="authors"]')).to_have_count(0)
    expect(panel.locator('[data-settings-id="inbox"]')).to_have_count(1)
    select_account_section(page, "background")
    expect(page.locator("#author-profile-background > h3")).to_be_focused()
    select_account_section(page, "basics")
    expect(name).to_have_value("Private revision")
    page.once("dialog", lambda dialog: dialog.dismiss())
    select_account_section(page, "settings")
    expect(page).to_have_url(site + "/admin/#authors")
    expect(name).to_have_value("Private revision")
    page.once("dialog", lambda dialog: dialog.dismiss())
    sign_out(page)
    expect(panel).to_be_hidden()
    expect(name).to_have_value("Private revision")
    page.once("dialog", lambda dialog: dialog.accept())
    select_account_section(page, "profile-back")
    expect(edit).to_be_visible()
    expect(panel.locator('[data-settings-id="basics"]')).to_have_count(0)
    expect(panel.locator('[data-settings-id="authors"]')).to_have_count(1)
    print("Passed peer profile identity, sections, cancelled navigation and sign-out for", signed_in_name)


def check_owner(browser):
    # Model the owner locally with a separate browser session and test UID.
    context = browser.new_context(viewport={"width": 360, "height": 710}, reduced_motion="reduce")
    context.route("**/*", serve)
    page = context.new_page()

    def owner_page(route):
        path = urlsplit(route.request.url).path.strip("/")
        html = (root / path / "index.html").read_text()
        digest = hashlib.sha256(b"reviewer/author").hexdigest()
        html, count = re.subn(r'("reviewerHash"\s*:\s*")[a-f0-9]+', lambda m: m[1] + digest, html)
        assert count == 1
        route.fulfill(body=html, content_type="text/html")

    page.route(re.compile(re.escape(site) + r"/(write|admin|profile|contribute)/"), owner_page)
    page.goto(site + "/profile/")
    page.locator("#profile-google").click()
    expect(page.locator("#private-profile")).to_be_visible()
    open_account_link(page, "Editorial dashboard")
    expect(page.locator("#workspace .metrics")).to_be_visible()
    panel = open_account_menu(page)
    assert panel.evaluate('element => element.matches(":modal")')
    expect(page.locator(".settings-nav-trigger, .settings-nav-dialog, #editorial-nav")).to_have_count(0)
    expect(panel.locator('[data-settings-id="admins"]')).to_have_count(1)
    expect(panel.locator('[data-settings-id="articles"]')).to_have_count(1)
    check_peer_profile(page, "Mohammad Ilyas")
    select_account_section(page, "settings")
    expect(page.locator("#heading")).to_be_focused()
    expect(page).to_have_url(site + "/admin/#settings")
    library_link = page.locator("#workspace").get_by_role("link", name="Library", exact=True)
    expect(library_link).to_have_attribute("href", "/write/#drafts")
    for width in [320, 1280]:
        page.set_viewport_size({"width": width, "height": 710})
        expect(library_link).to_be_in_viewport()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    panel = open_account_menu(page)
    assert not panel.evaluate('element => element.matches(":modal")')
    expanded_box = panel.bounding_box()
    content_box = page.locator("#workspace").bounding_box()
    panel.get_by_role("button", name="Collapse sidebar", exact=True).click()
    expect(panel).to_have_class(re.compile(r"\bis-settings-collapsed\b"))
    collapsed_box = panel.bounding_box()
    assert abs(expanded_box["x"] + expanded_box["width"] - collapsed_box["x"] - collapsed_box["width"]) < 1
    assert page.locator("#workspace").bounding_box() == content_box
    panel.get_by_role("button", name="Expand sidebar", exact=True).click()
    expect(panel).not_to_have_class(re.compile(r"\bis-settings-collapsed\b"))
    panel.get_by_role("button", name="Close account menu", exact=True).click()
    expect(page.locator(".account-toggle")).to_be_focused()
    library_link.press("Enter")
    expect(page).to_have_url(site + "/write/#drafts")
    expect(page.locator("#library-title")).to_be_focused()
    expect(page.locator("#library-sync #cloud-sync")).to_be_visible()
    page.locator("#library-back").click()
    expect(page.locator('.writing-step[aria-current="step"]')).to_be_focused()
    expect(page.locator(".writer-launch #cloud-sync")).to_be_visible()
    page.set_viewport_size({"width":360, "height":710})
    print("Passed Settings to Library navigation, keyboard focus and sync controls.")
    open_account_link(page, "Review inbox")
    expect(page.locator("#desk-title")).to_have_text("Review submissions")
    page.locator(".pub-write").click()
    title = page.locator("#post-title")
    expect(title).to_be_visible()
    sections = page.locator("#pub-nav > a, #pub-nav summary")
    expect(sections).to_have_text(["Home", "Articles", "Topics", "Authors", "About"])
    expect(page.locator(".workspace-nav")).to_have_count(0)
    expect(page.locator("main")).not_to_contain_text("A. Writer")
    expect(page.get_by_text("Cloud autosave", exact=True)).to_have_count(1)
    for width in [320, 360, 390, 768, 1280]:
        page.set_viewport_size({"width": width, "height": 710})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
        for link in sections.all():
            expect(link).to_be_in_viewport()
            assert link.bounding_box()["height"] >= 44
    page.set_viewport_size({"width": 360, "height": 710})
    page.evaluate("window.sameEditor = true")
    library = page.locator("#writer-library")
    editor = page.locator("#writer-editor")
    expect(editor.locator("#open-library, .desk-controls")).to_have_count(0)
    expect(editor.locator(".writer-launch #cloud-sync")).to_be_visible()
    search = library.locator("#library-search")
    drafts = library.locator("#library-drafts")
    published = library.locator("#library-published")
    rows = library.locator("#library-list .row:visible")

    def check_library():
        expect(page).to_have_url(site + "/write/#drafts")
        expect(library).to_be_visible()
        expect(editor).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # A published article's source is read-only. Resuming its private draft
    # must keep local changes even when the repository still has the old text.
    post = {"path": "_posts/2024-01-14-coastal-routes.md", "sha": "a" * 40}
    markdown = b"---\nlayout: post\ntitle: Coastal routes\n---\n\nThe published text."

    def repository(route):
        path = urlsplit(route.request.url).path
        assert route.request.method == "GET"
        if path.endswith("/git/trees/main"):
            data = {"truncated": False, "tree": [dict(post, type="blob")]}
        elif path.endswith("/contents/" + post["path"]):
            data = dict(post, encoding="base64", content=base64.b64encode(markdown).decode())
        else:
            return route.abort()
        route.fulfill(json=data, headers={"Access-Control-Allow-Origin": "*"})

    page.route("https://api.github.com/repos/ilyasferozi121-svg/Ilyasferozi.me/**", repository)
    title.fill("My unfinished article")
    page.locator("#cloud-sync").click()
    expect(page.locator("#cloud-status")).to_have_text("Synced to Google account")
    open_account_link(page, "My drafts")
    expect(page.locator("#account-panel")).to_be_hidden()
    check_library()
    expect(drafts).to_have_attribute("aria-pressed", "true")
    expect(published).to_have_attribute("aria-pressed", "false")
    expect(rows.locator(".record")).to_contain_text("My unfinished article")
    expect(rows.locator(".meta")).to_be_visible()
    expect(rows.locator(".current")).to_be_visible()
    page.go_back()
    expect(library).to_be_hidden()
    expect(editor).to_be_visible()
    expect(title).to_have_value("My unfinished article")
    page.go_forward()
    check_library()
    search.fill("unrelated")
    expect(rows).to_have_count(0)
    search.fill("UNFINISHED")
    expect(rows.locator(".next")).to_have_text("Continue")
    rows.locator(".next").press("Enter")
    expect(library).to_be_hidden()
    expect(title).to_be_visible()
    expect(title).to_have_value("My unfinished article")

    # The owner can move through an unfinished draft. Publishing takes them
    # back to the first invalid field, even if its step was hidden.
    page.set_viewport_size({"width": 320, "height": 710})
    panels = {
        "Write": ("post-title", "post-body", "open-writing-room"),
        "Details": ("post-summary", "post-domain", "post-tags", "post-date"),
        "Preview": ("preview-title", "preview-body"),
        "Publish": ("publish-checks", "publish-post"),
    }

    def step(name):
        expect(page.locator(".writing-step[aria-current=step]")).to_contain_text(name)
        for panel, controls in panels.items():
            for control in controls:
                expect(page.locator("#" + control)).to_be_visible(visible=panel == name)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name

    def advance(name):
        page.locator(".writing-next:visible").press("Enter")
        step(name)
        expect(page.locator(".writing-step[aria-current=step]")).to_be_focused()

    step("Write")
    expect(page.locator("#article-upload, #article-image-file, #upload-image")).to_have_count(0)
    body = page.locator("#post-body")
    summary = page.locator("#post-summary")
    domain = page.locator("select#post-domain[name=domain]")
    tags = page.locator("#post-tags")
    date = page.locator("#post-date")
    publish = page.locator("#publish-post")
    body.fill("A **field note** from the coast.")
    # The draft saved above without a domain, but publication requires one.
    page.locator(".writing-step", has_text="Publish").press("Space")
    step("Publish")
    publish.click()
    step("Details")
    expect(domain).to_be_focused()
    page.locator(".writing-back:visible").click()
    step("Write")
    title.clear()
    advance("Details")
    summary.fill("Observations from a coastal village.")
    expect(domain).to_have_accessible_name(re.compile("Primary domain"))
    expect(domain.locator("option:checked")).to_have_text("Choose a domain")
    assert domain.bounding_box()["y"] < tags.bounding_box()["y"]
    chosen = domain.select_option(index=1)[0]
    domain.press("Tab")
    expect(tags).to_be_focused()
    tags.fill("Coasts, Water")
    advance("Preview")
    expect(page.locator("#preview-publication")).to_contain_text(chosen)
    expect(page.locator("#preview-body strong")).to_have_text("field note")
    advance("Publish")
    expect(page.locator("#publish-meta")).to_contain_text(chosen)
    publish.click()
    step("Write")
    expect(title).to_be_focused()
    check_owner_source(page, body)
    page.locator("#open-writing-room").click()
    room = check_writing_room(page, body, owner=True)
    room.locator(".room-title").fill("Coastal perspectives")
    room.locator(".room-bottom [data-action=details]").click()
    room_domain = room.locator(".room-details select[data-field=domain]")
    expect(room_domain).to_have_value(chosen)
    entry = room.locator("[data-field=topics]")
    entry.fill("Tide")
    entry.press("Enter")
    expect(tags).to_have_value("Coasts, Water, Tide")
    room.get_by_role("button", name="Remove Tide").click()
    expect(tags).to_have_value("Coasts, Water")
    # Use the last available domain so this works with a custom editorial list.
    chosen = room_domain.select_option(index=domain.locator("option").count() - 1)[0]
    page.keyboard.press("Escape")
    room.locator(".room-header [data-action=done]").click()
    expect(room).to_be_hidden()
    step("Write")
    expect(title).to_have_value("Coastal perspectives")
    expect(body).to_have_value("A **field note** from the coast.")
    article_text = (body.input_value() + "\n\n## Harbour\n\n![Waves on the shore](/assets/perspectives/coast.webp)"
                    "\n\n## Estuary\n\nA fishing village.")
    body.fill(article_text)
    advance("Details")
    expect(domain).to_have_value(chosen)
    expect(tags).to_have_value("Coasts, Water")
    date.clear()
    advance("Preview")
    expect(page.locator("#preview-title")).to_have_text("Coastal perspectives")
    expect(page.locator("#preview-summary")).to_have_text("Observations from a coastal village.")
    expect(page.locator("#preview-publication")).to_contain_text(chosen)
    advance("Publish")
    expect(page.locator("#publish-meta")).to_contain_text(chosen)
    publish.click()
    step("Details")
    expect(date).to_be_focused()
    date.fill("2024-05-18")
    advance("Preview")
    page.locator(".writing-back:visible").click()
    step("Details")
    expect(date).to_have_value("2024-05-18")
    expect(domain).to_have_value(chosen)
    expect(summary).to_have_value("Observations from a coastal village.")
    check_details(page, step, advance)
    open_account_link(page, "My drafts")
    check_library()
    expect(rows.locator(".record")).to_contain_text("Coastal perspectives")
    rows.locator(".more").click()
    dialog = page.locator("#library-dialog")
    for label in ["Version history", "Make a copy", "Delete draft"]:
        expect(dialog.get_by_role("button", name=label)).to_be_visible()
    dialog.get_by_role("button", name="Version history").click()
    dialog.get_by_role("button", name="Save current version").click()
    expect(dialog).to_contain_text("Version saved")
    expect(dialog.get_by_role("button", name=re.compile("Coastal perspectives"))).to_be_visible()
    page.locator("#library-close").click()
    expect(dialog).to_be_hidden()
    page.locator("#library-backups").click()
    expect(dialog.locator("#export-drafts")).to_be_visible()
    expect(dialog.locator("#import-post")).to_be_visible()
    page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    page.locator("#library-back").click()
    step("Publish")
    expect(page.locator("#publish-title")).to_have_text("Coastal perspectives")
    open_account_link(page, "My drafts")
    page.locator("#library-new").click()
    step("Write")
    expect(title).to_have_value("")
    expect(body).to_have_value("")
    expect(domain).to_have_value("")
    expect(tags).to_have_value("")
    expect(summary).to_have_value("")
    expect(page.locator("#post-cover")).to_have_value("")
    expect(page.locator("#post-seo-title")).to_have_value("")
    expect(page.locator("#post-toc")).to_be_checked()
    print("Passed owner writing steps, full-screen edits, preview, validation and new draft reset.")

    open_account_link(page, "My drafts")
    published.click()
    expect(published).to_have_attribute("aria-pressed", "true")
    expect(drafts).to_have_attribute("aria-pressed", "false")
    expect(page.locator("#refresh-articles")).to_be_visible()
    expect(rows.locator(".next")).to_have_text("Edit")
    rows.locator(".next").click()
    expect(title).to_have_value("Coastal routes")
    expect(body).to_have_value(re.compile(r"^\s*The published text\.\s*$"))
    body.fill("A private revision.")
    advance("Details")
    page.locator("#seo-settings > summary").click()
    expect(page.locator("#search-url")).to_have_text(portfolio + "/blogs/coastal-routes/")
    expect(page.locator("#post-slug")).not_to_be_editable()
    open_account_link(page, "My drafts")
    drafts.click()
    rows.filter(has_text="Coastal perspectives").locator(".next").click()
    expect(title).to_have_value("Coastal perspectives")
    expect(body).to_have_value(article_text)
    expect(domain).to_have_value(chosen)
    expect(page.locator("#post-cover")).to_have_value("/assets/perspectives/coast.webp")
    expect(page.locator("#post-seo-title")).to_have_value("Life by the sea")
    expect(page.locator("#post-toc")).not_to_be_checked()
    # After the published list loads, automatic links avoid an existing URL.
    # A manually entered duplicate must be explained before a publication job.
    title.fill("Coastal routes")
    expect(page.locator("#search-url")).to_have_text(portfolio + "/blogs/coastal-routes-2/")
    title.fill("Coastal perspectives")
    advance("Details")
    page.locator("#seo-settings > summary").click()
    page.locator("#link-edit").click()
    page.locator("#post-slug").fill("coastal-routes")
    page.locator("#seo-settings > summary").click()
    page.locator(".writing-step", has_text="Publish").click()
    publish.click()
    step("Details")
    expect(page.locator("#post-slug")).to_be_focused()
    expect(page.locator("#slug-error")).to_contain_text("already in use")
    page.locator("#link-reset").click()
    open_account_link(page, "My drafts")
    published.click()
    expect(rows.locator(".next")).to_have_text("Resume edits")
    rows.locator(".next").click()
    expect(title).to_have_value("Coastal routes")
    expect(body).to_have_value("A private revision.")
    print("Passed Library navigation, search, draft switching and private edits to published articles.")

    # A restored version and an imported backup must not overwrite the active
    # draft, even if the original is linked to a published article.
    open_account_link(page, "My drafts")
    expect(rows).to_have_count(2)
    rows.filter(has_text="Coastal perspectives").locator(".more").click()
    dialog.get_by_role("button", name="Version history").click()
    dialog.get_by_role("button", name=re.compile("Coastal perspectives")).first.click()
    expect(dialog.locator(".version-preview")).to_contain_text("A **field note** from the coast.")
    dialog.get_by_role("button", name="Restore as a new draft").click()
    expect(title).to_have_value("Coastal perspectives (restored)")
    expect(domain).to_have_value(chosen)
    open_account_link(page, "My drafts")
    expect(rows).to_have_count(3)
    restored = rows.filter(has_text="(restored)")
    for choice in ["Keep draft", "Delete draft"]:
        restored.locator(".more").click()
        dialog.get_by_role("button", name="Delete draft").click()
        dialog.get_by_role("button", name=choice).click()
        expect(rows).to_have_count(3 if choice == "Keep draft" else 2)
    page.locator("#library-backups").click()
    with page.expect_download() as download:
        dialog.locator("#export-drafts").click()
    backup = download.value.path().read_bytes()
    dialog.locator("#import-post").set_input_files(
        dict(name="backup.json", mimeType="application/json", buffer=backup))
    expect(dialog).to_contain_text("Coastal routes")
    expect(rows).to_have_count(2)
    dialog.get_by_role("button", name="Import 2 drafts").click()
    expect(editor).to_be_visible()
    open_account_link(page, "My drafts")
    expect(rows).to_have_count(4)
    page.locator("#library-back").click()
    print("Passed Library version restore, confirmed deletion and reviewed JSON import.")

    assert page.evaluate("window.sameEditor && localStorage.popups === '1'")
    sign_out(page)
    expect(page.locator("#profile-google")).to_be_visible()
    expect(page.locator(".account-toggle")).to_be_hidden()
    context.close()
    print("Passed owner account navigation, in-place draft switching, sync and account sign-out.")


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
    check_session_loading(browser)
    check_personal_settings(browser)
    check_article_media(browser)
    check_publication_settings(browser)
    check_owner(browser)
    context = browser.new_context(viewport={"width": 360, "height": 780}, service_workers="block")
    context.route("**/*", serve)
    page = context.new_page()
    home = "/" if publication else "/perspectives/"
    page.goto(site + home)
    signin = page.get_by_role("link", name="Sign in", exact=True)
    sections = page.locator("#pub-nav > a, #pub-nav summary")
    topics = page.locator("#pub-nav summary")
    expect(sections).to_have_text(["Home", "Articles", "Topics", "Authors", "About"])
    for width in [320, 360, 390, 562, 768, 944, 945, 1280]:
        page.set_viewport_size({"width": width, "height": 780})
        expect(signin).to_be_in_viewport()
        expect(page.locator(".pub-write")).to_be_in_viewport()
        for link in sections.all():
            expect(link).to_be_in_viewport()
            target = link.bounding_box()
            assert min(target["width"], target["height"]) >= 44, (width, target)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    topics.press("Enter")
    page.keyboard.press("Tab")
    expect(page.locator(".pub-all").first).to_be_focused()
    page.keyboard.press("Escape")
    expect(topics).to_be_focused()
    expect(page.locator(".pub-subjects")).to_be_hidden()
    page.set_viewport_size({"width": 360, "height": 780})
    topics.click()
    subjects = page.locator('.pub-subjects')
    tag_link = subjects.locator('a[href$="#browse-tags"]')
    destination = tag_link if tag_link.count() else subjects.locator('a[href*="#domain-"]').first
    fragment = destination.get_attribute("href").split("#")[1]
    destination.click()
    expect(page).to_have_url(site + home + "topics/#" + fragment)
    expect(topics).to_have_attribute("aria-current", "page")
    expect(page.locator("#" + fragment)).to_be_in_viewport()
    assert page.locator("#" + fragment).bounding_box()["y"] >= page.locator(".pub-header").bounding_box()["height"]
    signin.click()
    expect(page).to_have_url(site + "/profile/")
    expect(page.locator("#remember-device")).to_be_checked()
    expect(page.locator('[data-google-login]')).to_have_count(1)
    expect(page.locator('input[type="password"],a[href$="/recover/"]')).to_have_count(0)
    assert "GitHub" not in page.locator("body").inner_text()
    page.locator("#profile-google").click()
    expect(page.locator("#private-profile")).to_be_visible()
    expect(page.locator(".workspace-nav")).to_have_count(0)
    expect(page.locator('#account-panel [href="/profile/#submissions"]')).to_have_count(1)
    assert topics.bounding_box()["y"] == sections.first.bounding_box()["y"]
    topics.click()
    page.locator(".account-toggle").click()
    expect(page.locator(".pub-subjects")).to_be_hidden()
    expect(page.locator("#account-panel")).to_be_in_viewport()
    page.keyboard.press("Escape")
    expect(page.locator("#account-panel")).to_be_hidden()
    expect(page.locator(".account-toggle")).to_be_focused()
    topics.click()
    expect(page.locator(".pub-subjects")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator(".pub-write")).to_have_attribute("href", "/contribute/#new")
    page.locator(".pub-write").click()
    expect(page.locator("#desk-work input[name=title]")).to_be_visible()
    expect(page.locator(".workspace-nav")).to_have_count(0)
    article = page.locator("#article-form")
    step = article.locator(".writing-step[aria-current=step]")
    advance = article.locator(".writing-next")
    back = article.locator(".writing-back")
    send = article.get_by_role("button", name="Submit for review", include_hidden=True)
    expect(step).to_contain_text("Write")
    expect(send).to_be_hidden()
    expect(back).to_be_hidden()
    title = article.locator("input[name=title]")
    body = article.locator("textarea[name=body]")
    expect(article.locator("select[name=domain]")).to_be_hidden()
    title.fill("The coast")
    body.fill("A **field note** from the coast.")
    advance.click()
    expect(step).to_contain_text("Details")
    expect(title).to_be_hidden()
    expect(send).to_be_hidden()
    article.locator("textarea[name=summary]").fill("A village by the sea.")
    advance.click()
    expect(step).to_contain_text("Review")
    expect(advance).to_be_hidden()
    send.click()
    expect(step).to_contain_text("Details")
    expect(article.locator("select[name=domain]")).to_be_focused()
    assert page.evaluate("!window.testSubmissions")
    article.get_by_role("button", name="Save draft").click()
    expect(article.get_by_role("button", name="Draft saved")).to_be_visible()
    expect(step).to_contain_text("Details")
    assert page.evaluate("testSubmissions[0].status") == "draft"
    # The full-screen editor and the desk must submit the same controls,
    # including a last tag entered without pressing Add.
    domain = page.locator('select[name=domain]')
    tag = page.locator("#article-tag")
    assert not domain.evaluate("el => el.checkValidity()") and not tag.evaluate("el => el.checkValidity()")
    chosen = domain.select_option(index=1)[0]
    page.locator(".topic-options button").first.click()
    tag.fill("Coastal livelihoods, coastal   LIVELIHOODS,")
    expect(page.locator(".topic-picked button")).to_have_count(2)
    back.click()
    expect(step).to_contain_text("Write")
    expect(title).to_have_value("The coast")
    page.get_by_role("button", name="Full-screen editor").click()
    room = check_writing_room(page, body, owner=False)
    edited, packed = check_contributor_tools(page, room, body)
    room.locator(".room-bottom [data-action=details]").click()
    expect(page.locator(".room-details select[name=domain]")).to_have_value(chosen)
    page.locator(".room-details .topic-picked button").first.click()
    tag.fill("River deltas")
    expected = "Coastal livelihoods,River deltas"
    assert page.locator("#article-form").evaluate("form => new FormData(form).get('topics')") == expected
    room.locator(".room-details [data-action=next]").click()
    expect(page.locator("#desk-work input[name=topics]")).to_have_value(expected)
    expect(domain).to_have_value(chosen)
    expect(step).to_contain_text("Details")
    advance.click()
    expect(step).to_contain_text("Review")
    expect(send).to_be_visible()
    expect(article.locator(".desk-domain")).to_have_text(chosen)
    expect(article.locator(".desk-preview-tags span")).to_have_text(expected.split(","))
    expect(article.locator(".guest-reading strong")).to_have_text("field note")
    expect(article.locator(".guest-reading table")).to_contain_text("Pasni")
    expect(article.locator(".guest-reading .footnotes")).to_contain_text("Field interviews")
    expect(article.locator(".desk-abstract")).to_have_text("A village by the sea.")
    article.locator(".writing-step", has_text="Write").click()
    expect(body).to_have_value(edited)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    article.locator(".writing-step", has_text="Review").click()
    send.click()
    expect(page.locator("#desk-status")).to_contain_text("Sent to the editor")
    submissions = page.evaluate("testSubmissions")
    assert [(row["status"], row["version"]) for row in submissions] == [("draft", 1), ("draft", 2), ("pending", 3)]
    assert submissions[-1]["data"]["domain"] == chosen and submissions[-1]["data"]["topics"] == expected
    assert submissions[-1]["data"]["body"] == packed
    print("Passed author writing steps, private draft, validation, preview, full-screen tag editing and submission.")
    page.evaluate("localStorage.role='admin'")
    page.goto(site + "/admin/")
    expect(page.locator("#dashboard")).to_be_visible()
    expect(page.locator(".workspace-nav")).to_have_count(0)
    expect(page.locator(".pub-write")).to_have_attribute("href", "/contribute/#new")
    expect(page.locator('#account-panel [href="/profile/#drafts"]')).to_have_count(1)
    expect(page.locator('#account-panel [href="/contribute/#review"]')).to_have_count(1)
    panel = open_account_menu(page)
    expect(panel.locator('[data-settings-id="admins"]')).to_have_count(0)
    expect(panel.locator('[data-settings-id="articles"]')).to_have_count(0)
    expect(panel.locator('[data-settings-id="authors"]')).to_have_count(1)
    check_peer_profile(page, "A. Writer")
    select_account_section(page, "settings")
    editor_library = page.locator("#workspace").get_by_role("link", name="Library", exact=True)
    expect(editor_library).to_have_attribute("href", "/write/#drafts")
    editor_library.click()
    expect(page.locator("#writer-library")).to_be_visible()
    expect(page.locator("#library-new")).to_be_hidden()
    expect(page.locator('#account-panel [href="/profile/#drafts"]')).to_have_count(1)
    page.goto(site + home)
    expect(page.locator(".account-toggle")).to_be_visible()
    expect(page.locator(".pub-write")).to_have_attribute("href", "/contribute/#new")
    expect(page.locator('#account-panel [href="/admin/"]')).to_have_count(1)
    page.evaluate("delete localStorage.role; localStorage.applicant='yes'")
    page.reload()
    expect(page.locator(".account-toggle")).to_be_visible()
    expect(page.locator(".pub-write")).to_have_attribute("href", site + home + "publish/" if publication else home + "publish/")
    expect(page.locator('#account-panel [href$="/#new"]')).to_have_count(0)
    page.evaluate("delete localStorage.applicant")
    print("Passed section links, topics, keyboard and author, admin and applicant shortcuts.")

    # The portfolio stays public even with a remembered session. Its main
    # Perspectives link must work before and after enabling the subdomain.
    if not publication or cutover:
        origin = portfolio if cutover else site
        for width, path in [(320, "/"), (1101, "/blogs/"), (1366, "/")]:
            page.set_viewport_size({"width": width, "height": 780})
            page.goto(origin + path)
            expect(page.locator(".account-nav, #desk-firebase-config, [data-google-login]")).to_have_count(0)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, path)
            if width <= 1100:
                page.locator(".nav-toggle").click()
            journal = page.locator("#main-navigation a", has_text="Perspectives")
            expect(journal).to_be_in_viewport()
            journal.click()
            expect(page).to_have_url(site + home)
            expect(page.locator(".account-toggle")).to_be_visible()
            assert page.evaluate("localStorage.popups==='1'")
        if cutover:
            page.goto(origin + "/")
            page.locator('footer a[href$="/profile/#settings"]').click()
            expect(page).to_have_url(site + "/profile/#settings")
            expect(page.locator("#settings-heading")).to_be_focused()
        print("Passed public portfolio and remembered Perspectives navigation on mobile and desktop.")

    # Start in another tab with no session storage. Sample every rendered frame,
    # including the time before the auth module finishes loading.
    page.close()
    page = context.new_page()
    page.add_init_script("""window.flashed = false;
        requestAnimationFrame(function check() {
          for (const item of document.querySelectorAll('[data-login-view],.account-enter'))
            if (item.getClientRects().length) window.flashed = true;
          requestAnimationFrame(check);
        });""")
    for path, selector in [(home, ".account-toggle"), (home + "articles/", ".account-toggle"),
                           ("/profile/", "#private-profile"),
                           ("/contribute/#new", "#desk-work input[name=title]")]:
        page.goto(site + path)
        expect(page.locator(selector)).to_be_visible()
        assert page.url == site + path
        if path == home:
            page.locator(".account-toggle").click()
            expect(page.locator('#account-panel a[href="/contribute/#profile"]')).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.locator("#account-panel")).to_be_hidden()
        assert page.evaluate("!window.flashed && localStorage.popups==='1'"), path
    page.evaluate("window.originalDesk=true")
    page.locator(".account-toggle").click()
    page.locator('#account-panel a[href="/contribute/#profile"]').click()
    expect(page.locator("#desk-work input[name=name]")).to_be_visible()
    assert page.evaluate("window.originalDesk && !window.flashed")
    page.evaluate("window.sameProfileForm=document.querySelector('.author-profile-editor')")
    select_account_section(page, "about")
    expect(page.locator('#author-profile-about > h3')).to_be_focused()
    assert page.evaluate("window.sameProfileForm === document.querySelector('.author-profile-editor')")
    expect(page.locator('#account-panel [data-settings-id="admins"], #account-panel [data-settings-id="accounts"]')).to_have_count(0)
    page.evaluate("window.testHoldSubmissionSave=true")
    page.locator('#desk-work textarea[name=bio]').fill("A profile draft retained while using the universal menu.")
    expect(page.locator("html")).to_have_attribute("data-test-save-pending", "true")
    sign_out(page)
    expect(page.locator('.account-toggle')).to_be_visible()
    expect(page.locator('#desk-status')).to_contain_text(re.compile(r"Wait.*profile save", re.I))
    expect(page.locator('#desk-work textarea[name=bio]')).to_have_value("A profile draft retained while using the universal menu.")
    page.evaluate("window.testResolveSubmissionSave()")
    expect(page.locator('.author-profile-save-status')).to_contain_text("Saved to your account")
    select_account_section(page, "basics")
    assert page.evaluate("window.sameProfileForm === document.querySelector('.author-profile-editor')")
    expect(page.locator('#desk-work input[name=name]')).to_have_value("A. Writer")
    print("Passed universal-menu author sections, role restrictions, form preservation and in-flight-save sign-out guard.")

    page.evaluate("localStorage.offline='yes'")
    page.goto(site + "/profile/#drafts")
    expect(page.locator("#private-profile")).to_be_hidden()
    page.get_by_text("Try again", exact=True).wait_for()
    assert page.evaluate("!window.flashed && localStorage.signedIn")
    page.evaluate("localStorage.removeItem('offline')")
    page.get_by_text("Try again", exact=True).click()
    expect(page.locator("#drafts")).to_be_visible()
    assert page.url == site + "/profile/#drafts"
    assert page.evaluate("localStorage.popups==='1'")

    open_account_link(page, "Account settings")
    expect(page).to_have_url(site + "/profile/#settings")
    expect(page.locator("#settings-heading")).to_be_focused()
    page.locator("#profile-remember").uncheck()
    expect(page.locator("#profile-duration")).to_contain_text("this tab only")
    page.reload()
    expect(page.locator("#private-profile")).to_be_visible()
    expect(page.locator("#profile-remember")).not_to_be_checked()
    other = context.new_page()
    other.goto(site + "/profile/")
    expect(other.locator("#profile-google")).to_be_visible()
    page.locator("#profile-remember").check()
    expect(other.locator("#private-profile")).to_be_visible()
    sign_out(page)
    expect(page.locator("#profile-google")).to_be_visible()
    assert page.evaluate("!sessionStorage.signedIn && !localStorage.signedIn")
    # Direct bookmarks use one sign-in page, then resume only an authorized destination.
    page.goto(site + "/contribute/?unexpected=private#new")
    expect(page.locator("#profile-google")).to_be_visible()
    assert urlsplit(page.url).path == "/profile/" and 'private' not in page.url
    page.locator("#profile-google").click()
    expect(page.locator("#desk-work input[name=title]")).to_be_visible()
    assert page.url == site + "/contribute/#new"
    assert page.evaluate("localStorage.popups==='2'")
    sign_out(page)
    expect(page.locator("#profile-google")).to_be_visible()
    page.goto(site + "/admin/#admins")
    expect(page.locator("#profile-google")).to_be_visible()
    page.locator("#profile-google").click()
    expect(page.locator("#private-profile")).to_be_visible()
    assert page.url == site + "/profile/"
    expect(page.locator('#account-panel [href="/admin/"]')).to_have_count(0)
    sign_out(page)
    expect(page.locator("#profile-google")).to_be_visible()
    # A linked identity or a stale non-Google session cannot unlock the desk.
    page.evaluate("""() => {
        localStorage.testProvider='github.com';
        localStorage.signedIn='yes';
        localStorage['ilyas.account.active']='1';
    }""")
    page.goto(site + "/contribute/#new")
    expect(page.locator("#profile-google")).to_be_enabled()
    assert urlsplit(page.url).path == "/profile/"
    assert page.evaluate("!localStorage.signedIn && !localStorage['ilyas.account.active']")
    expect(page.locator("#private-profile")).to_be_hidden()
    page.evaluate("delete localStorage.testProvider")
    page.locator("#profile-google").click()
    expect(page.locator("#desk-work input[name=title]")).to_be_visible()
    sign_out(page)
    expect(page.locator("#profile-google")).to_be_visible()
    print("Passed Google-only sign-in and rejected non-Google session recovery.")
    if cutover:
        cases = [
            ("/recover/?token=private", "/profile/#drafts"),
            ("/profile/#settings", "/profile/#settings"),
            ("/admin/?security&token=private#settings", "/admin/?security#settings"),
            ("/profile/?next=example.org#feedback", "/profile/#feedback"),
            ("/contribute/#item-ddef-1234", "/contribute/#item-ddef-1234"),
            ("/contribute/#new", "/contribute/#new"),
            ("/write/?article=_posts/2025-02-03-notes.md&other=private", "/write/?article=_posts%2F2025-02-03-notes.md"),
            ("/write/?article=//example.org#unknown", "/write/"),
        ]
        for old, new in cases:
            page.goto(portfolio + old, wait_until="commit")
            page.wait_for_url(site + new, timeout=5000)
        page.goto(portfolio + "/recover/library/")
        page.evaluate("""() => {
            localStorage['ilyas.account.active']='1';
            localStorage.signedIn='yes';
            localStorage['ilyasferozi.library.v3.author']='{"drafts":[]}';
            localStorage['ilyasferozi.library.v3.other']='other';
            localStorage['ilyasferozi.blog-drafts.v2']='owner';
        }""")
        page.reload()
        expect(page.locator('#end-session')).to_be_visible()
        expect(page.locator('#archive-files button')).to_have_count(0)
        page.evaluate("localStorage.role='admin'")
        page.reload()
        button = page.locator('#archive-files button')
        expect(button).to_have_count(1)
        with page.expect_download() as pending:
            button.click()
        assert pending.value.path().read_text() == '{"drafts":[]}'
        page.locator('#end-session').click()
        expect(page.locator('#end-session')).to_be_hidden()
        assert page.evaluate("!localStorage.popups && !localStorage.signedIn")
        print("Passed bookmark migration and administrator-only local draft export.")
    browser.close()
    print("Passed mobile session restoration, navigation, retry, persistence changes and sign-out.")
