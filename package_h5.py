#!/usr/bin/env python3
"""Build the static TapTap H5 archive from this checkout."""

from pathlib import Path
from struct import unpack
from shutil import copyfile
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "dist" / "wow-taptap-h5.zip"
RUNTIME_FILES = (
    "index.html", "visual-editor.html", "app.js", "arathi-terrain.js", "arathi.js",
    "canyon.js", "data.js", "frostpass.js", "icons.js", "sim.js",
    "class-icons.png", "crate-types.png",
)
RUNTIME_DIRS = {"js": {".js", ".css"}, "config": {".json"}, "lib": {".js"}, "audio": {".mp3"}}


def runtime_files():
    files = [ROOT / name for name in RUNTIME_FILES]
    for directory, suffixes in RUNTIME_DIRS.items():
        for path in sorted((ROOT / directory).rglob("*")):
            if path.suffix in suffixes and path.is_file():
                if not any(part.startswith(".") for part in path.relative_to(ROOT).parts):
                    files.append(path)
    return files


def archive_content(path):
    content = path.read_bytes()
    if path.name == "visual-editor.html":
        marker = b'<html lang="zh-CN">'
        if content.count(marker) != 1:
            raise ValueError("Could not mark visual-editor.html as a static package page")
        content = content.replace(marker, b'<html lang="zh-CN" data-taptap-package>')
    return content


def validate_store_screenshots(assets):
    screenshots = sorted(assets.glob("*-screenshot-*.png"))
    reference = assets / "03-screenshot-arathi.png"
    if reference not in screenshots:
        raise ValueError("Missing first screenshot: 03-screenshot-arathi.png")
    reference_size = None
    sizes = []
    for path in screenshots:
        with path.open("rb") as image:
            header = image.read(24)
        if len(header) != 24 or header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
            raise ValueError(f"Invalid PNG screenshot: {path.name}")
        width, height = unpack(">II", header[16:24])
        landscape = width >= 1280 and height >= 720 and 8 * height <= 5 * width and 3 * width <= 8 * height
        portrait = width >= 720 and height >= 1280 and 3 * height <= 8 * width and 8 * width <= 5 * height
        if not (landscape or portrait):
            raise ValueError(f"Screenshot dimensions out of range: {path.name} ({width}x{height})")
        if path == reference:
            reference_size = (width, height)
        sizes.append((path, width, height))
    reference_width, reference_height = reference_size
    for path, width, height in sizes:
        if width * reference_height != height * reference_width:
            raise ValueError(f"Screenshot ratio differs from first screenshot: {path.name}")
    print(f"Validated {len(sizes)} screenshots against {reference.name} ({reference_width}x{reference_height})")


def package_store_assets():
    assets = ROOT / "dist" / "taptap-store-assets"
    if not assets.is_dir():
        return
    validate_store_screenshots(assets)
    copyfile(ROOT / "GAME_GUIDE.md", assets / "11-game-guide.md")
    output = OUTPUT.with_name("wow-taptap-h5-store-assets.zip")
    with NamedTemporaryFile(dir=output.parent, suffix=".zip", delete=False) as temp:
        temporary = Path(temp.name)
    try:
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
            for path in sorted(assets.iterdir()):
                if path.is_file():
                    archive.write(path, path.name)
        with ZipFile(temporary) as archive:
            if archive.testzip():
                raise ValueError("Store assets archive integrity check failed")
        temporary.replace(output)
    finally:
        temporary.unlink(missing_ok=True)
    print(f"{output} ({output.stat().st_size:,} bytes)")


def main():
    OUTPUT.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=OUTPUT.parent, suffix=".zip", delete=False) as temp:
        temporary = Path(temp.name)
    try:
        with ZipFile(temporary, "w") as archive:
            archive.write(ROOT / "game.json", "game.json", compress_type=ZIP_DEFLATED, compresslevel=9)
            directory = ZipInfo("game/")
            directory.external_attr = (0o40755 << 16) | 0x10
            archive.writestr(directory, b"")
            for path in runtime_files():
                entry = ZipInfo("game/" + path.relative_to(ROOT).as_posix())
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, archive_content(path), compress_type=ZIP_DEFLATED, compresslevel=9)
        with ZipFile(temporary) as archive:
            bad_entry = archive.testzip()
            if bad_entry:
                raise ValueError(f"Archive integrity check failed for {bad_entry}")
        temporary.chmod(0o644)
        temporary.replace(OUTPUT)
    finally:
        temporary.unlink(missing_ok=True)
    print(f"{OUTPUT} ({OUTPUT.stat().st_size:,} bytes)")
    package_store_assets()


if __name__ == "__main__":
    main()
