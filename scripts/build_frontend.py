"""Build the workspace from versioned source layers into two runtime assets.

The legacy source layers remain readable for future refactoring, but browsers
fetch only workspace.bundle.{js,css}; order is preserved byte-for-byte.
No npm, JavaScript minifier, or network access is required.
"""
from pathlib import Path
import argparse

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / 'app' / 'static'
JS = ('app.js', 'v005.js', 'v006.js', 'v007.js', 'v008.js', 'v009.js')
CSS = ('style.css', 'v005.css', 'v006.css', 'v007.css', 'v008.css', 'v009.css')


def assemble(files, extension):
    chunks = []
    if extension == 'js':
        chunks.append("'use strict';\n")
    for name in files:
        contents = (STATIC / name).read_text(encoding='utf-8')
        chunks.append(f'\n/* LeadRescue source layer: {name} */\n')
        chunks.append(contents)
        chunks.append('\n;\n' if extension == 'js' else '\n')
    return ''.join(chunks)


def build(check=False):
    for extension, files in (('js', JS), ('css', CSS)):
        target = STATIC / f'workspace.bundle.{extension}'
        expected = assemble(files, extension)
        if check:
            if not target.is_file() or target.read_text(encoding='utf-8') != expected:
                raise SystemExit(f'Outdated frontend bundle: {target.name}; run python scripts/build_frontend.py')
        else:
            target.write_text(expected, encoding='utf-8')
            print(f'Built {target.name} ({len(expected.encode())} bytes)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true', help='Confirm that runtime bundles match the source layers')
    args = parser.parse_args()
    build(check=args.check)
