"""Regenerate committed web assets; this is optional and not part of npm build.

python -m venv /tmp/outkast-assets
/tmp/outkast-assets/bin/pip install -r scripts/assets-requirements.txt
/tmp/outkast-assets/bin/python scripts/optimize-assets.py
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent

image = Image.open(ROOT / "notices/logo-original.png")
for size in (192, 256, 512):
    filename = "logo.png" if size == 256 else f"icon-{size}.png"
    image.resize((size, size), Image.Resampling.LANCZOS).save(
        ROOT / "public" / filename, optimize=True, compress_level=9
    )
