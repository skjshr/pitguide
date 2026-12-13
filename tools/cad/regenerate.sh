#!/bin/sh
# Build the reference assembly independently of the site manifest or media.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p solids public/cad
python tools/cad/shell.py side
for section in tail mud bottom; do
    python tools/cad/body1.py "$section"
done
for section in inner hood; do
    python tools/cad/body.py "$section"
done
python tools/cad/buildcad.py
python - <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
p = Path('public/cad/Daytona675R-reference.step')
with ZipFile(p.with_suffix('.zip'), 'w', ZIP_DEFLATED) as archive:
    archive.write(p, p.name)
p.unlink()
PY
