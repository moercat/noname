"""Create deterministic resource archives without transcoding any source files."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile

spec = Path(sys.argv[1]).resolve()
data = json.loads(spec.read_text())
root = Path(data["distDir"]).resolve()
output = Path(data["output"]).resolve()
for pack in data["packs"]:
    pack["files"] = dict(sorted(pack["files"].items()))
    if pack["bundled"] or not pack["files"]:
        continue
    archive = output / f'{pack["id"]}.zip'
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_STORED) as target:
        for name, info in pack["files"].items():
            source = (root / name).resolve()
            if not source.is_relative_to(root):
                raise ValueError("Resource path escaped dist")
            payload = source.read_bytes()
            if hashlib.sha256(payload).hexdigest() != info["sha256"]:
                raise ValueError(f"Resource changed while packaging: {name}")
            entry = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_STORED
            target.writestr(entry, payload)
    digest = hashlib.sha256()
    with archive.open("rb") as stream:
        for block in iter(lambda: stream.read(8 * 1024 * 1024), b""):
            digest.update(block)
    pack["sha256"] = digest.hexdigest()
    pack["downloadSize"] = archive.stat().st_size
    pack["archive"] = f'{pack["id"]}-{digest.hexdigest()[:12]}.zip'
    archive.rename(output / pack["archive"])
spec.write_text(json.dumps(data, ensure_ascii=False))
