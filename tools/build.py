# -*- coding: utf-8 -*-
"""构建脚本：把图样模块渲染成 HTML + PNG，并组装评审图册。

用法：
    python tools/build.py            # 全部图 + 图册
    python tools/build.py 1 2        # 只渲染指定图号
    python tools/build.py --album    # 只组装图册
"""
from __future__ import annotations

import importlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

BUILD = ROOT / "build"
PNG_DIR = ROOT / "图样"

MODULES = [
    "fig_overview",
    "fig_flow",
    "fig_seq",
    "fig_data",
    "fig_modes",
    "fig_deploy",
    "fig_time",
    "fig_revision",
]


def load_figures():
    figs = []
    for name in MODULES:
        try:
            mod = importlib.import_module(name)
        except ModuleNotFoundError:
            continue
        if hasattr(mod, "FIGURES"):
            for fn, meta in mod.FIGURES:
                figs.append((fn, meta))
        else:
            figs.append((mod.build, mod.META))
    figs.sort(key=lambda x: x[1]["num"])
    return figs


def render_one(fn, meta) -> Path:
    BUILD.mkdir(exist_ok=True)
    PNG_DIR.mkdir(exist_ok=True)
    fig = fn()
    html = BUILD / f"{meta['slug']}.html"
    png = PNG_DIR / f"{meta['name']}.png"
    w, h = fig.shot(html, png)
    print(f"[{meta['num']:02d}] {meta['name']}  ->  {png.name}  ({w}×{h})")
    return png


def main(argv: list[str]) -> None:
    only_album = "--album" in argv
    wanted = {a for a in argv if a.isdigit()}
    figs = load_figures()
    pngs = []
    for fn, meta in figs:
        if only_album:
            p = PNG_DIR / f"{meta['name']}.png"
            if p.exists():
                pngs.append((meta, p))
            continue
        if wanted and str(meta["num"]) not in wanted:
            p = PNG_DIR / f"{meta['name']}.png"
            if p.exists():
                pngs.append((meta, p))
            continue
        pngs.append((meta, render_one(fn, meta)))
    if only_album or not wanted:
        import build_album
        build_album.build(figs, pngs)


if __name__ == "__main__":
    main(sys.argv[1:])
