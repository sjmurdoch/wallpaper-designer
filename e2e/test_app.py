import io
import re
import subprocess
import tomllib

import numpy as np
import pytest
from PIL import Image
from playwright.sync_api import expect

TILINGS = (
    "grid drop brick pm pg cm pmm p2 pmg pgg cmm p4 p4m p4g p3 p3m1 p31m p6 p6m"
).split()


def png(pixels):
    buffer = io.BytesIO()
    Image.fromarray(pixels.astype("uint8")).save(buffer, "PNG")
    return buffer.getvalue()


def upload(page, data, name="photo.png", mime="image/png"):
    page.locator("#file").set_input_files({"name": name, "mimeType": mime, "buffer": data})


def upload_and_wait(page, pixels):
    """Upload an image, using its proportions in the tile size note as the signal."""
    note = page.locator("#tile-note")
    before = note.text_content()
    upload(page, png(pixels))
    expect(note).not_to_have_text(before)


def choose(page, tiling):
    radio = page.locator(f"input[name=tiling][value={tiling}]")
    radio.check()
    expect(radio).to_be_checked()


def save(page, button="#save-tile"):
    with page.expect_download() as info:
        page.click(button)
    with Image.open(info.value.path()) as image:
        return info.value.suggested_filename, np.asarray(image.convert("RGBA")).astype(int)


def set_slider(page, key, value):
    page.locator(f"#{key}").evaluate(
        "(e, v) => { e.value = v; e.dispatchEvent(new Event('input'));"
        " e.dispatchEvent(new Event('change')) }",
        str(value),
    )


def gradient(height=300, width=400):
    y, x = np.mgrid[0:height, 0:width]
    return np.dstack([x * 255 / width, y * 255 / height, np.full_like(x, 90)])


def soft_blob(height=300, width=400):
    """An opaque lopsided blob that fades out before the image's edge."""
    y, x = np.mgrid[0:height, 0:width]
    r = np.hypot((x - width * 0.55) / width, (y - height * 0.5) / height)
    alpha = np.clip(1.2 - r * 3.2, 0, 1) * 255
    return np.dstack([gradient(height, width), alpha])


def test_footer_shows_the_built_commit(app):
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    footer = app.locator("#revision")
    expect(footer).to_contain_text(f"Revision {head[:7]}")
    expect(footer.locator("[title]")).to_have_attribute("title", head)


@pytest.mark.parametrize("tiling", TILINGS)
def test_fill_leaves_no_gaps(app, tiling):
    upload_and_wait(app, gradient())
    app.check("#transparent")
    choose(app, tiling)
    set_slider(app, "rotation", 23)
    name, tile = save(app)
    assert name == f"photo-{tiling}-tile-{tile.shape[1]}x{tile.shape[0]}.png"
    assert tile.shape[1] == 1024
    assert tile[..., 3].min() >= 254


@pytest.mark.parametrize("tiling", TILINGS)
def test_tile_edges_join_up(app, tiling):
    """Stamps that cross the tile's edge must continue on the opposite side."""
    upload_and_wait(app, soft_blob())
    app.select_option("#mode", "stamp")
    set_slider(app, "x", 0.4)
    set_slider(app, "y", 0.3)
    choose(app, tiling)
    _, tile = save(app)
    assert np.ptp(tile[..., 0]) > 50, "the stamp was not drawn"
    for axis in (0, 1):
        inside = np.abs(np.diff(tile, axis=axis)).max()
        across = np.abs(np.take(tile, 0, axis) - np.take(tile, -1, axis)).max()
        assert across <= inside + 2


def test_mirrored_tile_is_symmetric(app):
    upload_and_wait(app, gradient())
    choose(app, "pmm")
    _, tile = save(app)
    assert np.abs(tile - tile[:, ::-1]).mean() < 1
    assert np.abs(tile - tile[::-1]).mean() < 1


def test_upload_is_drawn_the_right_way_up(app):
    upload_and_wait(app, gradient())
    choose(app, "grid")
    _, tile = save(app)
    height, width = tile.shape[:2]
    assert height / width == pytest.approx(300 / 400, abs=0.01)
    expected = gradient(height, width)
    middle = (slice(20, -20), slice(20, -20), slice(0, 3))
    assert np.abs(tile[middle] - expected[middle]).max() <= 6


def test_bad_file_explains_itself_and_keeps_the_design(app):
    upload(app, b"not an image", name="notes.txt", mime="text/plain")
    expect(app.locator("#message")).to_contain_text("Could not open notes.txt")
    save(app)


def test_undo_redo_and_reload(app):
    set_slider(app, "rotation", 45)
    choose(app, "p6")
    output = app.locator("output[for=rotation]")
    app.click("#undo")
    expect(app.locator("input[value=pmm]")).to_be_checked()
    app.keyboard.press("Control+z")
    expect(output).to_have_text("0°")
    app.click("#redo")
    app.click("#redo")
    expect(output).to_have_text("45°")
    app.reload()
    expect(app.locator("input[value=p6]")).to_be_checked()
    expect(output).to_have_text("45°")


def test_dragging_the_preview_moves_the_image(app):
    box = app.locator("#preview").bounding_box()
    x, y = box["x"] + 300, box["y"] + 200
    app.mouse.move(x, y)
    app.mouse.down()
    app.mouse.move(x + 90, y, steps=4)
    app.mouse.up()
    # One copy is 180 px wide.
    expect(app.locator("output[for=x]")).to_have_text("50%")
    app.click("#undo")
    expect(app.locator("output[for=x]")).to_have_text("0%")


def test_wallpaper_has_the_chosen_size(app):
    app.select_option("#wallpaper-size", "1290x2796")
    name, image = save(app, "#save-wallpaper")
    assert name.endswith("1290x2796.png")
    assert image.shape[:2] == (2796, 1290)
    assert image[..., 3].min() == 255


def test_large_tiles_stay_within_the_canvas_limit(app):
    app.select_option("#tile-width", "4096")
    choose(app, "cmm")
    expect(app.locator("#tile-note")).to_contain_text("largest size")
    width, height = map(
        int, re.search(r"(\d+) × (\d+)", app.locator("#tile-note").text_content()).groups()
    )
    assert width * height <= 4096 * 4096


@pytest.mark.parametrize("width", [360, 720, 1280])
def test_layout_fits(app, width):
    app.set_viewport_size({"width": width, "height": 780})
    assert app.evaluate("document.documentElement.scrollWidth") <= width
    toolbar = app.locator(".toolbar").bounding_box()
    assert toolbar["x"] >= 0 and toolbar["x"] + toolbar["width"] <= width
    app.locator("#save-wallpaper").scroll_into_view_if_needed()
    expect(app.locator("#save-wallpaper")).to_be_in_viewport()


def test_cropping_keeps_only_the_chosen_part(app):
    upload_and_wait(app, gradient())
    choose(app, "grid")
    app.click("#crop")
    view = app.locator("#source")
    box = view.bounding_box()
    # Drag the left edge to the middle of the image.
    y = box["y"] + box["height"] / 2
    app.mouse.move(box["x"] + 12, y)
    app.mouse.down()
    app.mouse.move(box["x"] + box["width"] / 2, y, steps=4)
    app.mouse.up()
    expect(app.locator("output[for=cropLeft]")).to_have_text("50%")
    app.click("#crop")
    _, tile = save(app)
    height, width = tile.shape[:2]
    assert height / width == pytest.approx(300 / 200, abs=0.02)
    # Red rises from left to right across the original.
    assert tile[height // 2, 30:-30, 0].min() >= 125

    app.click("#clear-crop")
    _, tile = save(app)
    assert tile.shape[0] / tile.shape[1] == pytest.approx(300 / 400, abs=0.01)
    app.click("#undo")
    expect(app.locator("#clear-crop")).to_be_visible()


def test_crop_sliders_cannot_remove_the_whole_image(app):
    app.click("#crop")
    set_slider(app, "cropTop", 0.9)
    set_slider(app, "cropBottom", 0.9)
    expect(app.locator("output[for=cropBottom]")).to_have_text("5%")


def test_specification_gives_the_original_size_and_crop(app):
    upload_and_wait(app, np.full((1500, 3000, 3), 90, np.uint8))
    set_slider(app, "cropLeft", 0.25)
    with app.expect_download() as info:
        app.click("#save-specification")
    text = info.value.path().read_text(encoding="utf-8")
    saved = tomllib.loads(text)
    # The app works on a smaller copy of an image this large.
    assert (saved["image"]["width"], saved["image"]["height"]) == (3000, 1500)
    assert saved["crop"] == {"left": 0.25, "right": 0, "top": 0, "bottom": 0}
