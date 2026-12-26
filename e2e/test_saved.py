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
