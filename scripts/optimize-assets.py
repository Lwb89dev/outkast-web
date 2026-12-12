"""Regenerate committed web assets; this is optional and not part of npm build.

python -m venv /tmp/outkast-assets
/tmp/outkast-assets/bin/pip install -r scripts/assets-requirements.txt
/tmp/outkast-assets/bin/python scripts/optimize-assets.py
"""
from pathlib import Path
from PIL import Image
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
LATIN = "U+0000-036F,U+1E00-1EFF,U+2000-2BFF,U+FB00-FB06"

image = Image.open(ROOT / "notices/logo-original.png")
for size in (192, 256, 512):
    filename = "logo.png" if size == 256 else f"icon-{size}.png"
    image.resize((size, size), Image.Resampling.LANCZOS).save(
        ROOT / "public" / filename, optimize=True, compress_level=9
    )

for style in ("", "-italic"):
    output = ROOT / f"public/fonts/ubuntu-sans-latin{style}-variable.woff2"
    subset.main([
        str(ROOT / f"notices/fonts/ubuntu-sans{style}-variable.ttf"),
        f"--unicodes={LATIN}",
        "--flavor=woff2",
        f"--output-file={output}",
    ])
    # Distinguish the subset in its embedded names, retaining the original
    # copyright and licence records. The CSS family is an application alias.
    font = TTFont(output, recalcTimestamp=False)
    family = "Ubuntu Sans derivative OUTKAST Latin"
    names = {
        1: family,
        3: f"{family};{style or 'normal'}",
        4: family + (" Italic" if style else " Regular"),
        6: "UbuntuSans-derivative-OUTKASTLatin" + ("Italic" if style else "Regular"),
        16: family,
        25: "UbuntuSans-derivative-OUTKASTLatin",
    }
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())
    font.save(output)
