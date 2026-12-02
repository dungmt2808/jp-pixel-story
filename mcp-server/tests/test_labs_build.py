"""The generated mascot episode bundles (labs/mascot-motion/<page>.js) match their sources."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

LABS = Path(__file__).resolve().parents[2] / "labs" / "mascot-motion"


def test_episode_bundles_are_up_to_date() -> None:
    res = subprocess.run([sys.executable, str(LABS / "build_theater.py"), "--check"], capture_output=True, text=True)
    assert res.returncode == 0, res.stdout + res.stderr


def test_episode_footer_names_its_own_episode() -> None:
    for page, label in {"tsukimi": "お月見", "matane": "またね", "crafts": "編む・釣る", "theater": "タヌ劇場"}.items():
        text = (LABS / f"{page}.js").read_text(encoding="utf-8")
        assert f'D.fillText("{label}", SW - 160' in text, page
        assert "タヌ劇場 · demo" not in text


def test_studio_palettes_json_matches_palettes_py() -> None:
    import importlib.util

    spec = importlib.util.spec_from_file_location("studio_server_pal", LABS / "studio_server.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert (LABS / "palettes.json").read_text(encoding="utf-8") == mod.palettes_json_text(), (
        "labs/mascot-motion/palettes.json is stale: python3 labs/mascot-motion/studio_server.py --write-palettes"
    )
