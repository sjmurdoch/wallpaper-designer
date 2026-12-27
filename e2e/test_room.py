"""The room view. Timing is faked so that both paces are tested on any machine."""

import io
import json
import re
import struct
import tomllib
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from playwright.sync_api import expect

FAST = "const now = performance.now.bind(performance); performance.now = () => now() / 1000;"
SLOW = "const now = performance.now.bind(performance); performance.now = () => now() * 1000;"


def open_room(page):
    page.locator("input[name=view][value=room]").check()
    expect(page.locator("#room[data-state=ready]")).to_be_visible(timeout=60_000)
    expect(page.locator("#room-bar")).to_be_visible()


def choose(page, tiling):
    page.locator(f"input[name=tiling][value={tiling}]").check()


def shown(page):
    """The room as the person sees it."""
    png = page.locator("#room").screenshot()
    return np.asarray(Image.open(io.BytesIO(png)).convert("RGB")).astype(int)


def difference(a, b):
    return np.abs(a - b).mean()


# Tracing light in software takes every processor, and starves whatever runs
# beside it. `npm run e2e` runs these by themselves, after the others.
alone = pytest.mark.photo


@pytest.fixture
def fast(page):
    page.add_init_script(FAST)


@pytest.fixture
def slow(page):
    page.add_init_script(SLOW)


def test_fast_device_follows_every_change(fast, app):
    open_room(app)
    expect(app.locator("#live")).to_be_checked()
    expect(app.locator("#update-room")).to_be_hidden()
    expect(app.locator("output[for=size]")).to_have_text("27 cm")
    before = shown(app)
    assert before.std() > 25, "the room is blank"
    choose(app, "p6m")
    app.wait_for_timeout(1500)
    assert difference(before, shown(app)) > 2


def test_slow_device_waits_to_be_asked(slow, app):
    open_room(app)
    update = app.locator("#update-room")
    expect(app.locator("#live")).not_to_be_checked()
    expect(update).to_be_disabled()
    before = shown(app)
    choose(app, "p6m")
    expect(app.locator("#room-note")).to_contain_text("has changed")
    app.wait_for_timeout(500)
    # Only the note over the picture has changed so far.
    assert difference(before[200:], shown(app)[200:]) < 0.5
    update.click()
    expect(update).to_be_disabled()
    assert difference(before[200:], shown(app)[200:]) > 2


def test_live_can_be_turned_on_by_hand(slow, app):
    open_room(app)
    choose(app, "p4m")
    app.check("#live")
    expect(app.locator("#update-room")).to_be_hidden()
    expect(app.locator("#room-note")).to_have_text("")
    for tiling in ("p6", "p3", "pmm", "grid", "drop", "brick"):
        choose(app, tiling)
        app.wait_for_timeout(100)
    expect(app.locator("#live")).to_be_checked()


def test_looking_around_and_saving(fast, app):
    open_room(app)
    before = shown(app)
    app.locator("#room").focus()
    for _ in range(4):
        app.keyboard.press("ArrowLeft")
    app.wait_for_timeout(1000)
    assert difference(before, shown(app)) > 5
    with app.expect_download() as info:
        app.click("#save-room")
    assert info.value.suggested_filename == "wallpaper-pmm-room.png"
    with Image.open(info.value.path()) as image:
        assert np.asarray(image.convert("L")).std() > 20


def test_export_to_blender(fast, app):
    # Straight from the pattern view, so this opens the room too.
    with app.expect_download(timeout=90_000) as info:
        app.click("#export-blender")
    expect(app.locator("#blender-note")).to_contain_text("glTF 2.0")
    expect(app.locator("#room")).to_be_visible()
    expect(app.locator("#export-blender")).to_be_enabled()
    assert info.value.suggested_filename == "wallpaper-pmm-room.glb"
    data = Path(info.value.path()).read_bytes()
    magic, version, length, size, kind = struct.unpack_from("<4sIII4s", data)
    assert (magic, version, length, kind) == (b"glTF", 2, len(data), b"JSON")
    scene = json.loads(data[20 : 20 + size])
    assert "Victoria and Albert Museum" in scene["asset"]["copyright"]
    names = {node.get("name") for node in scene["nodes"]}
    assert {"Morris chair", "Mantel clock", "Sun", "Firelight", "View from the app"} <= names
    materials = {material["name"]: material for material in scene["materials"]}
    assert "baseColorTexture" in materials["Wallpaper"]["pbrMetallicRoughness"]
    # Blender ignores bump maps, so relief must be in normal maps.
    assert "normalTexture" in materials["Hours body"]
    assert "EXT_materials_bump" not in scene["extensionsUsed"]
    assert {light["type"] for light in scene["extensions"]["KHR_lights_punctual"]["lights"]} == {"directional", "spot"}


def test_room_without_webgl_says_so(page, site):
    page.add_init_script(
        "const get = HTMLCanvasElement.prototype.getContext;"
        "HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {"
        " return kind.startsWith('webgl') ? null : get.call(this, kind, ...rest) }"
    )
    page.goto(site)
    page.locator("#tile-note").filter(has_text="Saves").wait_for()
    page.locator("input[name=view][value=room]").check()
    expect(page.locator("#room-loading")).to_contain_text("needs WebGL")
    page.click("#export-blender")
    expect(page.locator("#blender-note")).to_contain_text("needs WebGL")
    page.locator("input[name=view][value=pattern]").check()
    expect(page.locator("#preview")).to_be_visible()


def test_room_opens_without_its_pictures(page, site):
    blocked = []
    for name in ("holland-park-carpet", "webb-birds"):
        page.route(f"**/{name}*", lambda route, _, name=name: (blocked.append(name), route.abort()))
    page.goto(site)
    page.locator("#tile-note").filter(has_text="Saves").wait_for()
    open_room(page)
    assert {"holland-park-carpet", "webb-birds"} == set(blocked)
    expect(page.locator("footer")).to_contain_text("© Victoria and Albert Museum, London")


@pytest.mark.parametrize("width", [360, 720])
def test_room_controls_fit(slow, app, width):
    app.set_viewport_size({"width": width, "height": 780})
    open_room(app)
    assert app.evaluate("document.documentElement.scrollWidth") <= width
    choose(app, "p4")
    expect(app.locator("#room-note")).to_contain_text("has changed")
    views, bar, tools = (
        app.locator(s).bounding_box() for s in (".views", "#room-bar", ".toolbar")
    )
    assert views["x"] + views["width"] <= bar["x"]
    assert bar["x"] + bar["width"] <= width
    assert bar["y"] + bar["height"] <= tools["y"]


def test_photo_without_webgpu_explains_itself(fast, app):
    app.evaluate("Object.defineProperty(navigator, 'gpu', { value: undefined })")
    open_room(app)
    button = app.locator("#render-photo")
    button.click()
    expect(app.locator("#room-note")).to_contain_text("needs WebGPU", timeout=30_000)
    expect(button).to_have_text("Render photo")
    # The quick view carries on as before.
    before = shown(app)
    choose(app, "p6m")
    app.wait_for_timeout(1000)
    assert difference(before[200:], shown(app)[200:]) > 2


@alone
def test_photo_renders_once_when_asked(webgpu_app):
    """Software rendering is too slow to finish a photo, but it can start one."""
    app = webgpu_app
    # One frame of tracing in software can hold up the browser for several seconds.
    slowly = 40_000
    assert app.evaluate("navigator.gpu.requestAdapter().then(Boolean)")
    open_room(app)
    button = app.locator("#render-photo")
    note = app.locator("#room-note")
    button.click()
    expect(button).to_have_text("Stop rendering", timeout=slowly)
    expect(note).to_contain_text("Tracing the light", timeout=90_000)
    # Clicking, or trying to go past the furthest view, changes nothing.
    app.locator("#room").click()
    app.keyboard.press("-")
    app.set_viewport_size({"width": 700, "height": 610})
    app.wait_for_timeout(1500)
    expect(button).to_have_text("Stop rendering")
    # A change goes back to the quick view, and does not start another photo.
    choose(app, "p4")
    expect(button).to_have_text("Render photo", timeout=slowly)
    app.wait_for_timeout(2000)
    expect(button).to_have_text("Render photo")
    expect(note).not_to_contain_text(re.compile("photo|Tracing"), timeout=slowly)
    button.click()
    expect(button).to_have_text("Stop rendering", timeout=slowly)
    app.locator("#room").press("ArrowLeft")
    expect(button).to_have_text("Render photo", timeout=slowly)
    button.click()
    expect(button).to_have_text("Stop rendering", timeout=slowly)
    button.click()
    expect(button).to_have_text("Render photo", timeout=slowly)
    expect(note).not_to_contain_text(re.compile("photo|Tracing"), timeout=slowly)


@alone
def test_photo_has_a_design_changed_while_the_room_was_closed(webgpu_app):
    """https://github.com/sjmurdoch/wallpaper-designer/issues/1"""
    app = webgpu_app
    # Notes each canvas that is sent to the graphics hardware: only the walls' paper is one
    # once the furniture has been.
    app.evaluate("""() => {
        window.sent = [];
        const copy = GPUQueue.prototype.copyExternalImageToTexture;
        GPUQueue.prototype.copyExternalImageToTexture = function (from, ...rest) {
            if (from.source instanceof HTMLCanvasElement) sent.push(from.source.toDataURL());
            return copy.call(this, from, ...rest);
        };
    }""")
    button = app.locator("#render-photo")

    def photo():
        app.evaluate("sent.length = 0")
        button.click()
        expect(app.locator("#room-note")).to_contain_text("Tracing the light", timeout=90_000)
        button.click()
        expect(button).to_have_text("Render photo", timeout=40_000)
        return set(app.evaluate("sent"))

    open_room(app)
    first = photo()
    assert first
    assert photo() <= first, "The same design has nothing new to send"
    app.locator("input[name=view][value=pattern]").check()
    choose(app, "p4")
    open_room(app)
    assert photo() - first


def test_photo_code_is_only_loaded_when_asked_for(fast, app):
    requests = []
    app.on("request", lambda r: requests.append(r.url))
    open_room(app)
    assert not [u for u in requests if "photo" in u or u.endswith(".tza")]


def specification(page):
    with page.expect_download() as info:
        page.click("#save-specification")
    assert info.value.suggested_filename.endswith("-specification.toml")
    return tomllib.loads(info.value.path().read_text(encoding="utf-8"))


def test_specification_records_the_design_and_the_view(fast, app):
    # The opening view is recorded even if the room was never opened.
    first = specification(app)
    assert first["tiling"]["id"] == "pmm"
    assert first["image"]["name"] == "Sample image"
    home = first["room"]["view"]

    choose(app, "p6m")
    open_room(app)
    app.locator("#room").focus()
    for key in ["ArrowLeft", "ArrowUp", "+"]:
        app.keyboard.press(key)
    second = specification(app)
    assert second["tiling"] == {
        "id": "p6m", "name": "Snowflake", "symmetry_group": "p6m",
    }
    view = second["room"]["view"]
    assert view["target"] == home["target"]
    assert all(view[key] != home[key] for key in ["turn", "tilt", "distance"])
    app.click("#reset-look")
    assert specification(app)["room"]["view"] == home


def test_specification_restores_the_view(fast, app):
    with app.expect_download() as info:
        app.click("#save-specification")
    text = info.value.path().read_text(encoding="utf-8").replace("turn = 21.0", "turn = -5.0")

    def load():
        app.locator("#specification-file").set_input_files(
            {"name": "view.toml", "mimeType": "", "buffer": text.encode()}
        )
        expect(app.locator("#specification-note")).to_contain_text("Specification loaded")

    # Loaded before the room has been opened, and again while it is showing.
    load()
    open_room(app)
    assert specification(app)["room"]["view"]["turn"] == -5
    turned = shown(app)
    app.click("#reset-look")
    app.wait_for_timeout(1000)
    assert difference(turned, shown(app)) > 5
    load()
    app.wait_for_timeout(1000)
    assert difference(turned, shown(app)) < 1
