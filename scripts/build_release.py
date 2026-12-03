"""Build a source release without logs, local reports, credentials or caches."""

import hashlib
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from dmranalyzer import __version__

out = ROOT / "dist"
out.mkdir(exist_ok=True)
name = "DMRAnalyzer-v" + __version__
archive = out / (name + ".zip")
paths = [ROOT / f for f in ("README.md", "LICENSE", "RELEASE_NOTES.md", "pyproject.toml", "Avvia_DMRAnalyzer.command", "Avvia_DMRAnalyzer.bat", "avvia.sh")]
for folder in ("dmranalyzer", "tests", "scripts", "docs"):
    paths.extend(p for p in (ROOT / folder).rglob("*") if p.is_file() and "__pycache__" not in p.parts and p.suffix not in (".pyc", ".log", ".zip"))
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
    for path in sorted(paths):
        z.write(path, name + "/" + path.relative_to(ROOT).as_posix())
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
(out / "SHA256SUMS.txt").write_text(digest + "  " + archive.name + "\n", encoding="utf-8")
print(archive)
