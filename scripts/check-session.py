"""Run with Python Playwright and Chromium against a Jekyll build. All requests stay local."""
import shutil
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

root = Path(sys.argv[1] if len(sys.argv) > 1 else "_site").resolve()
site = "https://portfolio.test"
# Exercise the shipped session and access modules, with a delayed Google sign-in
# restoration and an approved author. No real identity or database is used.
fixtures = {
    "firebase-app.js": "export function initializeApp() { return {} }",
    "firebase-auth.js": """
        const user = {uid:'author', displayName:'A. Writer', emailVerified:true};
        export const browserSessionPersistence=sessionStorage, browserLocalPersistence=localStorage;
        export function initializeAuth(app,{persistence}) {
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
          auth.persistence.removeItem('signedIn');
          if (auth.currentUser) next.signedIn='yes';
          auth.persistence=next;
        }
        export async function signOut(auth) { auth.persistence.removeItem('signedIn'); auth.currentUser=null; }
    """,
    "firebase-firestore-lite.js": """
        export const getFirestore=()=>({}), doc=(db,collection)=>collection;
        export const getDocs=async()=>({docs:[]}), collection=()=>{}, query=()=>{}, where=()=>{};
        export async function getDoc(collection) {
          if (localStorage.offline) throw new Error('Offline');
          const docs={deskAccounts:{role:'member',email:'author@example.org'},
                      deskProfiles:{handle:'writer',data:{name:'A. Writer'}}};
          return {data:()=>docs[collection]};
        }
    """,
}


def serve(route):
    url = urlsplit(route.request.url)
    if url.hostname == "www.gstatic.com" and Path(url.path).name in fixtures:
        return route.fulfill(body=fixtures[Path(url.path).name], content_type="text/javascript",
                             headers={"Access-Control-Allow-Origin": site})
    if url.hostname == "portfolio.test":
        file = (root / url.path.lstrip("/")).resolve()
        if file.is_dir():
            file = file / "index.html"
        if file.is_relative_to(root) and file.is_file():
            return route.fulfill(path=file)
    route.abort()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
    context = browser.new_context(viewport={"width": 360, "height": 780}, service_workers="block")
    context.route("**/*", serve)
    page = context.new_page()
    page.goto(site + "/profile/")
    expect(page.locator("#remember-device")).to_be_checked()
    page.locator("#profile-google").click()
    expect(page.locator("#private-profile")).to_be_visible()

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
    for path, selector in [("/blogs/", ".account-toggle"), ("/profile/", "#private-profile"),
                           ("/contribute/#new", "#desk-work input[name=title]")]:
        page.goto(site + path)
        expect(page.locator(selector)).to_be_visible()
        assert page.url == site + path
        assert page.evaluate("!window.flashed && localStorage.popups==='1'"), path
    page.evaluate("window.originalDesk=true")
    page.locator(".account-toggle").click()
    page.locator('#account-panel a[href="/contribute/#profile"]').click()
    expect(page.locator("#desk-work input[name=name]")).to_be_visible()
    assert page.evaluate("window.originalDesk && !window.flashed")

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
    page.locator(".profile-out").click()
    expect(page.locator("#profile-google")).to_be_visible()
    assert page.evaluate("!sessionStorage.signedIn && !localStorage.signedIn")
    browser.close()
    print("Passed mobile session restoration, navigation, retry, persistence changes and sign-out.")
