#!/usr/bin/env bash
# Re-theme the fork island from a Matugen palette file.
#
# Usage: tools/apply-material-palette.sh [colors.css]
#   default colors.css: ~/.config/gtk-4.0/colors.css
#
# Reads the Material tokens (surface_container, on_surface, primary,
# on_primary, outline_variant, primary_container, primary_fixed, error)
# and rewrites the currently-hardcoded fork values in stylesheet.css,
# ui/islandFx.js and ui/views/dashboard/graph.js. The OLD_* constants
# below record what is currently in those files; this script rewrites
# them to the new values on each successful run, so it stays correct
# across repeated palette changes. Commit the result yourself.
#
# Does not touch GSettings defaults or the macOS-bar tweak's own rules
# beyond the shared tokens. Wayland needs a logout/login (or nested
# test) after re-theming for the shell to load the new CSS/JS.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COLORS="${1:-$HOME/.config/gtk-4.0/colors.css}"

# --- currently applied palette (updated by this script) ---
OLD_SURFACE_CONTAINER="#1c211b"
OLD_SURFACE_CONTAINER_HIGH="#272b25"
OLD_ON_SURFACE="#e0e4db"
OLD_PRIMARY="#a0d49b"
OLD_ON_PRIMARY="#073910"
OLD_OUTLINE_VARIANT="#424940"
OLD_PRIMARY_CONTAINER="#225025"
OLD_PRIMARY_FIXED="#bbf0b6"
OLD_ERROR="#ffb4ab"
OLD_PRIMARY_RGB="160, 212, 155"
OLD_ON_SURFACE_RGB="224, 228, 219"
OLD_GRAPH_PRIMARY="0.63, 0.83, 0.61"
OLD_GRAPH_ERROR="1.0, 0.71, 0.67"
OLD_GRAPH_ON_SURFACE="0.88, 0.89, 0.86"

[ -f "$COLORS" ] || { echo "palette file not found: $COLORS" >&2; exit 1; }

ROOT="$ROOT" COLORS="$COLORS" SELF="${BASH_SOURCE[0]}" \
OLD_SURFACE_CONTAINER="$OLD_SURFACE_CONTAINER" \
OLD_SURFACE_CONTAINER_HIGH="$OLD_SURFACE_CONTAINER_HIGH" \
OLD_ON_SURFACE="$OLD_ON_SURFACE" \
OLD_PRIMARY="$OLD_PRIMARY" \
OLD_ON_PRIMARY="$OLD_ON_PRIMARY" \
OLD_OUTLINE_VARIANT="$OLD_OUTLINE_VARIANT" \
OLD_PRIMARY_CONTAINER="$OLD_PRIMARY_CONTAINER" \
OLD_PRIMARY_FIXED="$OLD_PRIMARY_FIXED" \
OLD_ERROR="$OLD_ERROR" \
OLD_PRIMARY_RGB="$OLD_PRIMARY_RGB" \
OLD_ON_SURFACE_RGB="$OLD_ON_SURFACE_RGB" \
OLD_GRAPH_PRIMARY="$OLD_GRAPH_PRIMARY" \
OLD_GRAPH_ERROR="$OLD_GRAPH_ERROR" \
OLD_GRAPH_ON_SURFACE="$OLD_GRAPH_ON_SURFACE" \
python3 - <<'PY'
import os, re, sys
from pathlib import Path

root = Path(os.environ["ROOT"])
colors_path = Path(os.environ["COLORS"])
text = colors_path.read_text()

def token(name):
    m = re.search(rf"--{re.escape(name)}\s*:\s*(#[0-9a-fA-F]{{6}})\s*;", text)
    if not m:
        sys.exit(f"token --{name} not found in {colors_path}")
    return m.group(1).lower()

def rgb_of(hexv):
    return tuple(int(hexv[i:i+2], 16) for i in (1, 3, 5))

def css_rgb(hexv):
    return ", ".join(str(c) for c in rgb_of(hexv))

def graph_rgb(hexv):
    parts = []
    for c in rgb_of(hexv):
        s = f"{c/255:.2f}"
        parts.append("1.0" if s == "1.00" else s)
    return ", ".join(parts)

def luminance(rgb):
    def f(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (f(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def contrast(a, b):
    l1, l2 = luminance(a), luminance(b)
    return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)

new = {name: token(name) for name in (
    "surface_container", "surface_container_high", "on_surface", "primary", "on_primary",
    "outline_variant", "primary_container", "primary_fixed", "error")}

env = os.environ
mappings = [
    ("surface_container", env["OLD_SURFACE_CONTAINER"].lower(), new["surface_container"]),
    ("surface_container_high", env["OLD_SURFACE_CONTAINER_HIGH"].lower(), new["surface_container_high"]),
    ("on_surface", env["OLD_ON_SURFACE"].lower(), new["on_surface"]),
    ("primary", env["OLD_PRIMARY"].lower(), new["primary"]),
    ("on_primary", env["OLD_ON_PRIMARY"].lower(), new["on_primary"]),
    ("outline_variant", env["OLD_OUTLINE_VARIANT"].lower(), new["outline_variant"]),
    ("primary_container", env["OLD_PRIMARY_CONTAINER"].lower(), new["primary_container"]),
    ("primary_fixed", env["OLD_PRIMARY_FIXED"].lower(), new["primary_fixed"]),
    ("error", env["OLD_ERROR"].lower(), new["error"]),
    ("primary_rgb", env["OLD_PRIMARY_RGB"], css_rgb(new["primary"])),
    ("on_surface_rgb", env["OLD_ON_SURFACE_RGB"], css_rgb(new["on_surface"])),
    ("graph_primary", env["OLD_GRAPH_PRIMARY"], graph_rgb(new["primary"])),
    ("graph_error", env["OLD_GRAPH_ERROR"], graph_rgb(new["error"])),
    ("graph_on_surface", env["OLD_GRAPH_ON_SURFACE"], graph_rgb(new["on_surface"])),
]

for label, a, b in [
    ("on_surface on surface_container", new["on_surface"], new["surface_container"]),
    ("on_surface on surface_container_high", new["on_surface"], new["surface_container_high"]),
    ("on_primary on primary", new["on_primary"], new["primary"]),
    ("on_surface on primary_container", new["on_surface"], new["primary_container"]),
]:
    r = contrast(rgb_of(a), rgb_of(b))
    print(f"contrast {label}: {r:.2f}:1" + ("  (warning: below 4.5:1)" if r < 4.5 else ""))

targets = [root / "stylesheet.css", root / "ui/islandFx.js",
           root / "ui/views/dashboard/graph.js"]
for path in targets:
    s = path.read_text()
    orig = s
    # pass 1: current -> placeholder (avoids collisions when new == another old)
    for name, old, _new in mappings:
        s = s.replace(old, f"@@MAT_{name.upper()}@@")
    # pass 2: placeholder -> new palette value
    for name, _old, newval in mappings:
        n = s.count(f"@@MAT_{name.upper()}@@")
        if n:
            print(f"{path.name}: {name} x{n} -> {newval}")
        s = s.replace(f"@@MAT_{name.upper()}@@", newval)
    if path.name == "stylesheet.css":
        import datetime
        s = re.sub(r"Fork theme \(Sakib, \d{4}-\d{2}-\d{2}\)",
                   f"Fork theme (Sakib, {datetime.date.today().isoformat()})", s, count=1)
    if s != orig:
        path.write_text(s)
        print(f"updated {path}")
    else:
        print(f"no change: {path}")

# record the new palette as the current one for the next run
self_path = Path(os.environ["SELF"])
if not self_path.is_absolute():
    self_path = Path.cwd() / self_path
s = self_path.read_text()
updates = {
    "OLD_SURFACE_CONTAINER": new["surface_container"],
    "OLD_SURFACE_CONTAINER_HIGH": new["surface_container_high"],
    "OLD_ON_SURFACE": new["on_surface"],
    "OLD_PRIMARY": new["primary"],
    "OLD_ON_PRIMARY": new["on_primary"],
    "OLD_OUTLINE_VARIANT": new["outline_variant"],
    "OLD_PRIMARY_CONTAINER": new["primary_container"],
    "OLD_PRIMARY_FIXED": new["primary_fixed"],
    "OLD_ERROR": new["error"],
    "OLD_PRIMARY_RGB": css_rgb(new["primary"]),
    "OLD_ON_SURFACE_RGB": css_rgb(new["on_surface"]),
    "OLD_GRAPH_PRIMARY": graph_rgb(new["primary"]),
    "OLD_GRAPH_ERROR": graph_rgb(new["error"]),
    "OLD_GRAPH_ON_SURFACE": graph_rgb(new["on_surface"]),
}
for key, val in updates.items():
    pat = re.compile(rf'^{key}="[^"]*"', re.M)
    assert pat.search(s), f"self-update pattern not found for {key}"
    s = pat.sub(f'{key}="{val}"', s, count=1)
self_path.write_text(s)
print("recorded new palette in apply-material-palette.sh")
print("next: git diff --stat, then relogin to see the new theme")
PY
