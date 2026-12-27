"""Saved designs, in one browser and between two, through a relay in a local process."""

import socket
import subprocess
import time
import urllib.request
import uuid

import pytest
from playwright.sync_api import expect

from conftest import ROOT, open_app

RELAY = "https://sync.dcs2002.org"


def set_hue(page, value):
    page.get_by_label("Hue").evaluate(
        "(input, value) => { input.value = value; for (const type of ['input', 'change'])"
        " input.dispatchEvent(new Event(type, { bubbles: true })) }",
        str(value),
    )


def hue(page):
    return page.evaluate("JSON.parse(localStorage['wallpaper-designer']).hue")


def save(page, name):
    page.get_by_label("Name for this design").fill(name)
    page.get_by_role("button", name="Save", exact=True).click()


def test_designs_are_saved_opened_and_deleted(app):
    set_hue(app, 90)
    save(app, "Hall")
    expect(app.locator("#saved-note")).to_have_text("Hall saved.")
    set_hue(app, -40)
    save(app, "Attic")
    app.reload()
    expect(app.locator("#saved ul li button:first-child")).to_have_text(["Attic", "Hall"])
    app.get_by_role("button", name="Open Hall").click()
    assert hue(app) == 90
    # Opening one can be undone, as with any other change.
    app.get_by_role("button", name="Undo").click()
    assert hue(app) == -40
    save(app, "hall")
    expect(app.locator("#saved-note")).to_have_text("hall replaced.")
    app.get_by_role("button", name="Delete Attic").click()
    app.get_by_role("dialog").get_by_role("button", name="Delete").click()
    expect(app.locator("#saved ul li button:first-child")).to_have_text(["hall"])
    app.reload()
    expect(app.locator("#saved ul li button:first-child")).to_have_text(["hall"])


@pytest.fixture(scope="module")
def relay():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    process = subprocess.Popen(["node", "kit/relay/test-server.ts", str(port)], cwd=ROOT)
    for _ in range(100):
        try:
            socket.create_connection(("localhost", port), timeout=1).close()
            break
        except OSError:
            time.sleep(0.05)
    yield f"http://localhost:{port}"
    process.kill()
    process.wait()


@pytest.fixture
def another(browser, site, relay):
    """Another device. The site is the one that is published, so its relay is stood in for."""
    opened = []

    def answer(route):
        url = route.request.url.replace(RELAY, relay)
        request = urllib.request.Request(url, data=route.request.post_data_buffer)
        with urllib.request.urlopen(request) as reply:
            route.fulfill(body=reply.read(), headers={
                "access-control-allow-origin": "*", "content-type": "application/json",
            })

    def make(fragment=""):
        context = browser.new_context(viewport={"width": 1000, "height": 700})
        context.route(f"{RELAY}/**", answer)
        app = open_app(context.new_page(), site + fragment)
        opened.append((context, app))
        return next(app)

    yield make
    for context, app in opened:
        # Runs its check for page errors.
        next(app, None)
        context.close()


def names(page):
    return page.locator("#saved ul li button:first-child")


def come_back(page):
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")


def test_two_devices_share_designs(another):
    laptop = another(f"#invite=test-{uuid.uuid4().hex}")
    sync = laptop.locator("#sync")
    set_hue(laptop, 90)
    save(laptop, "Hall")
    sync.get_by_role("button", name="Turn on sync").click()
    expect(sync).to_contain_text("(this device)")
    assert laptop.evaluate("localStorage['wallpaper-designer:designs']") is None
    sync.get_by_role("button", name="Add a device").click()
    link = sync.get_by_label("Link").input_value()

    tablet = another(link[link.index("#"):])
    other = tablet.locator("#sync")
    other.get_by_role("button", name="Join").click()
    expect(sync).to_contain_text("It should show", timeout=15_000)
    sync.get_by_role("button", name="Add", exact=True).click()
    expect(names(tablet)).to_have_text(["Hall"], timeout=15_000)
    tablet.get_by_role("button", name="Open Hall").click()
    assert hue(tablet) == 90

    save(tablet, "Attic")
    expect(other.get_by_role("status")).to_have_text("Up to date.")
    come_back(laptop)
    expect(names(laptop)).to_have_text(["Attic", "Hall"], timeout=15_000)
    laptop.reload()
    expect(names(laptop)).to_have_text(["Attic", "Hall"])


def test_a_tab_with_an_older_version_says_why_it_cannot_save(another):
    laptop = another(f"#invite=test-{uuid.uuid4().hex}")
    sync = laptop.locator("#sync")
    sync.get_by_role("button", name="Turn on sync").click()
    expect(sync).to_contain_text("(this device)")
    # As a newer version does, when it is opened in another tab.
    laptop.evaluate("""() => new Promise((resolve) => {
    const request = indexedDB.open('wallpaper-designer:sync');
    request.onsuccess = () => {
      const tx = request.result.transaction('meta', 'readwrite');
      const store = tx.objectStore('meta');
      const me = store.get('me');
      me.onsuccess = () => store.put({ ...me.result, v: 99, rev: me.result.rev + 1 }, 'me');
      tx.oncomplete = () => { request.result.close(); resolve(); };
    };
  })""")
    save(laptop, "Hall")
    expect(laptop.locator("#saved-note")).to_contain_text("newer version")
    expect(names(laptop)).to_have_count(0)


def test_designs_are_exported_imported_and_deleted(app, tmp_path):
    set_hue(app, 90)
    save(app, "Hall")
    data = app.locator("#saved-data")
    with app.expect_download() as info:
        data.get_by_role("button", name="Export").click()
    path = tmp_path / "designs.json"
    info.value.save_as(path)
    save(app, "Attic")

    def confirm(name):
        app.get_by_role("dialog").get_by_role("button", name=name).click()

    app.locator("#saved-data input[type=file]").set_input_files(path)
    expect(app.get_by_role("dialog")).to_contain_text("It will replace what is here now: 2 designs.")
    confirm("Replace")
    expect(names(app)).to_have_text(["Hall"])
    data.get_by_role("button", name="Delete everything…").click()
    confirm("Delete everything")
    expect(data.get_by_role("status")).to_contain_text("Everything has been deleted")
    expect(names(app)).to_have_count(0)
    assert app.evaluate("Object.keys(localStorage)") == []
    app.locator("#saved-data input[type=file]").set_input_files(path)
    confirm("Replace")
    # Saved before the page goes, not only asked for.
    expect(names(app)).to_have_text(["Hall"])
    app.reload()
    expect(names(app)).to_have_text(["Hall"])


AXE = (ROOT / "node_modules/axe-core/axe.min.js").read_text()


def violations(page):
    # Not a script tag, which the page's security policy refuses.
    page.evaluate(AXE)
    return page.evaluate("""async () => {
      const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
      const { violations } = await axe.run({ runOnly: tags });
      return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 150)).join(' ; ')}`);
    }""")


@pytest.mark.parametrize("width", [390, 1280])
def test_no_detectable_accessibility_problems(app, width):
    app.set_viewport_size({"width": width, "height": 800})
    save(app, "Hall")
    problems = {"pattern": violations(app)}
    app.get_by_role("button", name="Delete Hall").click()
    problems["question"] = violations(app)
    app.keyboard.press("Escape")
    app.locator("input[name=view][value=room]").check(force=True)
    expect(app.locator("#room-loading")).to_be_hidden(timeout=60_000)
    problems["room"] = violations(app)
    assert {screen: found for screen, found in problems.items() if found} == {}
