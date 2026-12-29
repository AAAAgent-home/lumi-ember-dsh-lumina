"""Build Lumina Still 01 without re-encoding its approved WebP files.

Requires Python 3.9+ and Pillow with WebP support.
    python tools/still-release.py [--source visual-lab/Still-r01]
    python tools/still-release.py --check

The check reads only assets/stills. A build never replaces an existing tree.
To review a new edition, generate it in a fresh checkout and review the pins.
"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import stat
import sys
import tempfile

try:
    from PIL import Image
except ImportError:
    sys.exit("still-release requires Pillow with WebP support")


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "assets" / "stills"
IDS = tuple("lm-still-" + suffix for suffix in (
    "glasshouse", "aquarium", "piano", "archives", "harbor", "lanterns", "airmail", "mirror"
))
FIELDS = ("id", "label", "number", "description", "x", "y", "narrow", "stillOnly")
SIZES = {"lite": (1280, 720), "native": (1672, 941), "thumbs": (384, 216)}
# SHA-256 of sorted "sha256  group/id.webp\n" rows. Binds thumbnails too,
# since upstream supplies their lengths but no individual checksums.
PINS = {
    "lite": "9a0425e19179f8f546eaffcb383559bd4c71a3c55bc642aceabf2edb7d534abc",
    "native": "4f4f7d311f377395497ff33eb4981ff1683855b93cd230f30dac6b92025a1069",
    "thumbs": "8064bee1c88143fddd0f15563cb1bac98adc0fcfba8c63ab3775a5556da252c6",
}
CATALOG_SHA = "b51d5ee6ecdd2fc7c13d7aaa568122ee745cde4edc50dec74a1dd08e95281882"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def plain(path, directory=False):
    info = path.lstat()
    kind = stat.S_ISDIR if directory else stat.S_ISREG
    reparse = getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    require(kind(info.st_mode) and not reparse, f"unsafe file type: {path.name}")
    return info


def read(path):
    require(0 < plain(path).st_size <= 2 * 1024 * 1024, f"invalid length: {path.name}")
    return path.read_bytes()


def unique(pairs):
    item = dict(pairs)
    require(len(item) == len(pairs), "duplicate JSON key")
    return item


def decode(data):
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique)


def catalog(rows, public=False):
    require(type(rows) is list and len(rows) == len(IDS), "expected eight illustrations")
    entries = []
    for number, (key, row) in enumerate(zip(IDS, rows), 1):
        require(type(row) is dict and row.get("id") == key, f"ID/order mismatch at {number}")
        require(set(FIELDS) <= row.keys(), f"missing catalog field: {key}")
        if public:
            require(set(row) == set(FIELDS), f"unexpected catalog field: {key}")
        require(row["number"] == f"{number:02d}" and row["stillOnly"] is True,
                f"number/stillOnly mismatch: {key}")
        for field in ("x", "y", "narrow"):
            require(type(row[field]) is int and 0 <= row[field] <= 100, f"invalid {field}: {key}")
        for field in ("label", "description"):
            require(type(row[field]) is str and row[field].strip(), f"invalid {field}: {key}")
        entries.append({field: row[field] for field in FIELDS})
    return (json.dumps(entries, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def check_image(name, data, size):
    # This edition uses only one VP8 chunk, with no metadata or trailing payload.
    require(data[:4] == b"RIFF" and data[8:16] == b"WEBPVP8 "
            and int.from_bytes(data[4:8], "little") == len(data) - 8
            and int.from_bytes(data[16:20], "little") == len(data) - 20,
            f"unexpected WebP container: {name}")
    with Image.open(io.BytesIO(data), formats=["WEBP"]) as image:
        require(image.size == size and image.n_frames == 1, f"wrong dimensions/frames: {name}")
        image.load()


def collect(source):
    plain(source, directory=True)
    files = {}
    for variant in ("lite", "native"):
        base = source / variant
        for directory in (base, base / "walls", base / "thumbs"):
            plain(directory, directory=True)
        manifest = decode(read(base / "manifest.json"))
        require(type(manifest) is dict and manifest.get("edition") == "Lumina · Still 01"
                and manifest.get("variant") == variant, f"invalid {variant} edition")
        rows = manifest.get("walls")
        public = catalog(rows)
        require(files.setdefault("catalog.json", public) == public, "catalog/focus mismatch")
        for key, row in zip(IDS, rows):
            filename = key + ".webp"
            require(row.get("file") == "walls/" + filename and row.get("thumb") == "thumbs/" + filename,
                    f"noncanonical source path: {key}")
            for field in ("width", "height", "bytes", "thumbBytes"):
                require(type(row.get(field)) is int, f"invalid {field}: {key}")
            require((row["width"], row["height"]) == SIZES[variant], f"declared size: {key}")
            # Never use a manifest value as a path or copy a whole source directory.
            wall = read(base / "walls" / filename)
            thumb = read(base / "thumbs" / filename)
            require(row["bytes"] == len(wall) and row["thumbBytes"] == len(thumb),
                    f"declared length: {key}")
            require(row.get("sha256") == digest(wall), f"source SHA-256 mismatch: {key}")
            files[variant + "/" + filename] = wall
            require(files.setdefault("thumbs/" + filename, thumb) == thumb,
                    f"thumbnail mismatch: {key}")
    return files


def validate(files):
    data = files["catalog.json"].replace(b"\r\n", b"\n")
    require(catalog(decode(data), public=True) == data and digest(data) == CATALOG_SHA,
            "unapproved catalog content")
    for group, size in SIZES.items():
        rows = []
        for key in sorted(IDS):
            name = f"{group}/{key}.webp"
            data = files[name]
            check_image(name, data, size)
            rows.append(f"{digest(data)}  {name}\n")
        require(digest("".join(rows).encode("ascii")) == PINS[group], f"unapproved {group} content")


def inspect(directory):
    plain(directory, directory=True)
    require({p.name for p in directory.iterdir()} == {*SIZES, "catalog.json"},
            "unexpected or missing top-level assets")
    files = {"catalog.json": read(directory / "catalog.json")}
    for group in SIZES:
        folder = directory / group
        plain(folder, directory=True)
        require({p.name for p in folder.iterdir()} == {key + ".webp" for key in IDS},
                f"unexpected or missing {group} assets")
        for key in IDS:
            name = f"{group}/{key}.webp"
            files[name] = read(directory / name)
    validate(files)
    return files


def publish(files):
    validate(files)
    OUTPUT.parent.mkdir(exist_ok=True)
    plain(OUTPUT.parent, directory=True)
    if os.path.lexists(OUTPUT):
        inspect(OUTPUT)
        return "already verified, unchanged"
    # Stage on the destination volume and verify the bytes read back from disk.
    with tempfile.TemporaryDirectory(prefix=".still-release-", dir=OUTPUT.parent) as staging:
        ready = Path(staging) / "stills"
        ready.mkdir()
        for group in SIZES:
            (ready / group).mkdir()
        for name, data in files.items():
            with (ready / name).open("xb") as handle:
                handle.write(data)
        require(inspect(ready) == files, "staged files differ")
        require(not os.path.lexists(OUTPUT), "output appeared while staging")
        ready.rename(OUTPUT)
    return "published"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="verify only the runtime tree")
    mode.add_argument("--source", type=Path, help="path to the Still-r01 source folder")
    args = parser.parse_args()
    if args.check:
        plain(OUTPUT.parent, directory=True)
        files = inspect(OUTPUT)
        result = "verified offline"
    else:
        files = collect(args.source or ROOT / "visual-lab" / "Still-r01")
        result = publish(files)
    print(json.dumps({"result": result, "illustrations": len(IDS), "webp": len(files) - 1,
                      "bytes": sum(map(len, files.values())), "catalogSha256LF": CATALOG_SHA}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        sys.exit(f"still-release: {exc}")
