"""Serve the production build from a subpath, as GitHub Pages does."""

import functools
import http.server
import shutil
import sys
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


@pytest.fixture(scope="session")
def site(tmp_path_factory):
    dist = ROOT / "dist"
    assert (dist / "index.html").exists(), "Run `npm run build` first"
    root = tmp_path_factory.mktemp("site")
    shutil.copytree(dist, root / "wallpaper")
    handler = functools.partial(QuietHandler, directory=str(root))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/wallpaper/"
    server.shutdown()


@pytest.fixture
def app(page, site):
    """The app with its sample image drawn. Fails the test on any page error."""
    yield from open_app(page, site)


@pytest.fixture
def webgpu_app(browser_type, site):
    """The app in full Chromium with software WebGPU, which works on any machine.

    The slimmer headless shell that other tests use cannot draw WebGPU to a canvas.
    """
    args = ["--enable-unsafe-webgpu", "--use-webgpu-adapter=swiftshader"]
    if sys.platform == "linux":
        # Without a graphics card, Chromium's graphics process crashes when it draws
        # WebGPU to a canvas, unless everything else goes through software Vulkan too.
        args += [
            "--enable-features=Vulkan", "--use-vulkan=swiftshader",
            "--use-angle=swiftshader", "--disable-vulkan-surface",
        ]
    browser = browser_type.launch(channel="chromium", args=args)
    page = browser.new_page(viewport={"width": 700, "height": 600})
    yield from open_app(page, site)
    browser.close()


def open_app(page, site):
    problems = []
    page.on("pageerror", lambda error: problems.append(str(error)))
    page.on("console", lambda m: problems.append(m.text) if m.type == "error" else None)
    page.on("requestfailed", lambda r: problems.append(f"failed: {r.url}"))
    page.goto(site)
    page.locator("#tile-note").filter(has_text="Saves").wait_for()
    yield page
    assert problems == []
