#!/usr/bin/env python3
"""Build the static TapTap H5 archive from this checkout."""

from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "dist" / "wow-taptap-h5.zip"
RUNTIME_FILES = (
    "index.html", "visual-editor.html", "app.js", "arathi-terrain.js", "arathi.js",
    "canyon.js", "data.js", "frostpass.js", "icons.js", "sim.js",
)
RUNTIME_DIRS = {"js": {".js", ".css"}, "config": {".json"}, "lib": {".js"}}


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


def main():
    OUTPUT.parent.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=OUTPUT.parent, suffix=".zip", delete=False) as temp:
        temporary = Path(temp.name)
    try:
        with ZipFile(temporary, "w") as archive:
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


if __name__ == "__main__":
    main()
