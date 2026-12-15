#!/usr/bin/env python3
"""Regression tests for server-side Luanda-only multiplayer rooms."""
from pathlib import Path
import os
import re
import sys

# Node tooling may export NODE=/usr/bin/node, while server.py uses NODE as its cluster index.
os.environ.pop("NODE", None)
os.environ.pop("NODES", None)
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402


def check(name, condition):
    if not condition:
        raise AssertionError(name)
    print(f"✓ {name}")


def main():
    check("regular street rooms are pinned to Luanda", server._mp_room("rua@Benguela") == "rua@Luanda")
    check("regular interior rooms keep their place but use Luanda", server._mp_room("iv:banco@Benguela") == "iv:banco@Luanda")
    check("regular private-house rooms keep their owner but use Luanda", server._mp_room("casa#42@Moxico Leste") == "casa#42@Luanda")
    check("legacy or missing room suffixes are pinned to Luanda", server._mp_room("rua") == "rua@Luanda" and server._mp_room("") == "rua@Luanda")
    check("Luanda rooms remain unchanged", server._mp_room("rua@Luanda") == "rua@Luanda")
    check("admins retain access to development-province rooms", server._mp_room("rua@Benguela", True) == "rua@Benguela")
    check("legacy admin rooms without a province suffix default to Luanda", server._mp_room("rua", True) == "rua@Luanda")
    check("room normalization remains within the server's 40-character limit", len(server._mp_room("iv:" + "x" * 60 + "@Benguela")) <= 40)
    check("street detection ignores the province suffix", server._mp_is_street("rua@Luanda") and server._mp_is_street("rua@Benguela"))
    check("interiors are not treated as street rooms", not server._mp_is_street("iv:banco@Luanda"))
    check("Luanda is recognized only from its room suffix", server._mp_is_luanda("rua@Luanda") and server._mp_is_luanda("iv:banco@Luanda") and not server._mp_is_luanda("rua@Benguela"))
    check("regular players normalized from any province receive Luanda rooms", server._mp_is_luanda(server._mp_room("rua@Moxico Leste")) and server._mp_is_luanda(server._mp_room("iv:banco@Benguela")))
    check("relocated Welcome entrance coordinates pass multiplayer validation", server._mp_position("rua@Luanda", 15, 51.2) == (15.0, 51.2))
    city_source = (ROOT / "city.js").read_text(encoding="utf-8")
    walk_match = re.search(r"const WALK = \[(.*?)\];", city_source, re.S)
    walk_rects = tuple(tuple(float(v) for v in match) for match in re.findall(
        r"x0:\s*(-?[0-9.]+),\s*x1:\s*(-?[0-9.]+),\s*z0:\s*(-?[0-9.]+),\s*z1:\s*(-?[0-9.]+)",
        walk_match.group(1) if walk_match else "",
    ))
    check("server Luanda walk limits match the client map", walk_rects == server.MP_LUANDA_WALK)
    check("out-of-map street coordinates are clamped to Luanda walk bounds", server._mp_position("rua@Luanda", 400, 400) == (178.0, 148.0))
    check("interior coordinates are bounded without changing normal local positions", server._mp_position("iv:banco@Luanda", 3, -4) == (3.0, -4.0) and server._mp_position("iv:banco@Luanda", 400, -400) == (30.0, -30.0))
    check("development-map coordinates preserve Creator province-map positions", server._mp_position("rua@Benguela", -470, 900) == (-470.0, 900.0))
    check("development-map coordinates stay broadly bounded", server._mp_position("rua@Benguela", 5000, 5000) == (1200.0, 3000.0))

    old_agg, old_players, old_cap, old_cluster = server.AGG, server.PLAYERS, server.SHARD_CAP, server.CLUSTER
    try:
        server.AGG = {'t': 0, 'chs': {}, 'pol': 0, 'sh': {}}
        server.PLAYERS = {}
        server.SHARD_CAP = 1
        server.CLUSTER = False
        first, second = server._shard(0), server._shard(0)
        check("Luanda still respects the configured shard capacity", first == 1 and second == 2)
    finally:
        server.AGG, server.PLAYERS, server.SHARD_CAP, server.CLUSTER = old_agg, old_players, old_cap, old_cluster
    print("\n19 multiplayer room-and-coordinate regression tests passed.")


if __name__ == "__main__":
    main()
