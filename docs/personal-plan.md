# Personal fork plan — Sakib's Material bar setup

Goal: keep the island features (media, OSD, dev-task alerts, OTP, dashboard)
**without** the top-bar takeover. The bar stays exactly as-is:
Material-Gnome theme panel, Just Perfection (clock centre, position 0),
Top Bar Organizer's curated left/centre/right ordering, Dhruva dock at bottom
(dynamic-panel/hybrid-panel off).

Fork: https://github.com/SakibShahariar/notchbar (from snehangshu2002/notchbar)
Local: ~/Projects/notchbar — GPL-3.0-or-later, keep LICENSE + notices intact.

## Phase 0 — Safety net (no behaviour change)

- [ ] Work on branch `personal/material-bar`; keep fork `main` == upstream/main
      so `git fetch upstream && git merge upstream/main` stays clean.
- [ ] Back up the installed copy:
      `cp -a ~/.local/share/gnome-shell/extensions/notchbar@snehangshu2002.github.io ~/Projects/notchbar-upstream-0.2.1.bak`
- [ ] Record current dconf overrides (`dconf dump /org/gnome/shell/extensions/notchbar/`):
      only real override today is `tweak-island-quick-settings=false`
      (schema default is true), plus same-as-default `island-style='notch'`.
- [ ] Rule for this fork: **never push a `v*` tag** — `.github/workflows/release.yml`
      would build a GitHub release and attempt an extensions.gnome.org upload
      under this account. Personal builds are packed locally instead.

## Phase 1 — Settings-only trial on the installed upstream copy

Prove the UX with gsettings alone before touching fork code:

```bash
S=org.gnome.shell.extensions.notchbar
gsettings set $S tweak-macos-topbar false        # the big one: no transparent/black bar takeover
gsettings set $S tweak-island-quick-settings false # already false; keep QS menu stock
gsettings set $S auto-hide-idle true              # idle pill gone -> centre clock untouched at rest
gsettings set $S island-style 'pill'              # floating pill, not edge-fused notch
gsettings set $S notification-peek false          # trial: stock GNOME banners (decision D1)
gnome-extensions enable notchbar@snehangshu2002.github.io
```

Acceptance (all must hold, screenshot the bar before/after):
- [ ] Panel looks identical to pre-trial: Material-Gnome panel styling,
      organizer order intact (GSConnect, appindicators, update-checker,
      github-notifier, ytrawl, keyboard, a11y, Quick Settings last on right;
      Vitals/netspeed on left), Logo Menu untouched.
- [ ] Centre clock visible and clickable (calendar opens) while idle.
- [ ] Volume change shows island OSD; media shows compact/expanded card.
- [ ] `sleep 12` in bash shows task flash (note: user's shell is fish, so the
      ~/.bashrc hook at line 33 only covers bash; use `island run` from fish).
- [ ] Disable -> no leftover actors/classes on #panel (Looking Glass `lg`),
      no JS errors in `journalctl -f -o cat /usr/bin/gnome-shell | grep -i dynamic-island`.
- [ ] Lock/unlock cycle clean.

Rollback: `gnome-extensions disable …` and reset the keys above.

## Phase 2 — Codify the trial winners as fork defaults (1 small commit)

Only settings that won in Phase 1. Defaults-only diff = tiny upstream merge surface.

- [ ] `schemas/org.gnome.shell.extensions.notchbar.gschema.xml`:
      `tweak-macos-topbar` default true->false,
      `tweak-island-quick-settings` default true->false,
      plus trial winners for `auto-hide-idle`, `notification-peek`,
      `mascot-enabled` (see decisions below).
- [ ] `glib-compile-schemas schemas/` (compiled output is gitignored).
- [ ] `metadata.json`: mark modified (GPL §5a) — e.g. `version-name`
      `0.2.1+sakib.1`, name stays Notchbar; add `docs/personal-plan.md`
      change log entry with date. Do not touch LICENSE.
- [ ] `README.md` settings table rows 250-253/376: update the two
      "on by default" claims to match the fork defaults.
- [ ] Commit + push to fork branch (per global rule: push after commit).

## Phase 2b — Theme the island (Material palette)

The island is pure `#000` + white text + iOS blue `#4da3ff` accent; the
desktop theme is Matugen Material You (`~/.config/gtk-4.0/colors.css`,
wallpaper source `#dc5312`, dark scheme, accent-orange). Desktop panel is
already a floating transparent pill (`gnome-shell.css` #panel: width
100%-60px, margin 2px, height 30px, text `#f9ddd3`).

Palette mapping (St CSS has no `var()`, so values are hardcoded in the fork;
re-map when the Matugen palette changes):

| Upstream token | Fork (Material token) | Value |
| --- | --- | --- |
| island bg `#000` | `surface_container` | `#2b1c17` |
| island fade `#000` | `surface_container` | `#2b1c17` |
| white text `#fff` / `rgba(255,255,255,x)` | `on_surface` / same alpha | `#f9ddd3` / `rgba(249,221,211,x)` |
| secondary text tiers | `on_surface_variant` (where a solid is needed) | `#dcc1b8` |
| accent `#4da3ff`, `rgba(77,163,255,x)` | `primary` | `#ffb59a` / `rgba(255,181,154,x)` |
| black text on accent | `on_primary` | `#5b1b00` |
| island border `rgba(255,255,255,.09)` | `outline_variant` | `#55433c` |
| glow blue `rgba(0,120,215,.31)`, islandFx `DEFAULT_GLOW [0,120,215]` | `primary` | `[255,181,154]` |
| graph `normal/down [0.30,0.64,1.0]` | `primary` | `[1.0,0.71,0.60]` |
| graph `crit [1.0,0.27,0.23]` | `error` | `#ffb4ab` |

Keep functional semantics: task success green, recording-red,
privacy dots (mic/camera/screen) stay recognisable; `warn` amber stays.

Files: `stylesheet.css` (bg, accent 11x + 2 rgba, glow, fades, text tiers,
header contrast comment), `ui/islandFx.js` (DEFAULT_GLOW + contrast comment),
`ui/views/dashboard/graph.js` (COLORS). One commit, `feat(theme): …`.
Acceptance: island pill/card/dashboard visibly warm Material on the live
bar, contrast of secondary text still >= 4.5:1 on the new surface,
album-art glow still drifts (now primary-tinted by default), graphs
readable in System tab.

## Phase 3 — Install the fork, run upstream tests

- [ ] Replace installed dir with symlink (upstream Option 3, README:294-304):
      `ln -s ~/Projects/notchbar ~/.local/share/gnome-shell/extensions/notchbar@snehangshu2002.github.io`
      (after Phase 0 backup). Wayland: log out/in for the shell to pick it up;
      test in nested session first where possible.
- [ ] Upstream tests (`docs/development.md`): run single scripts via
      `tests/nested/run.sh <test>` — at least `t_island`, `t_macos_look`,
      `t_qslook`, `t_banner`, `t_features`. Expect `t_macos_look`/`t_qslook`
      assertions about *defaults* to need updating in the fork branch.
- [ ] CLAUDE.md checklist: enable/disable x3, lock/unlock, fullscreen hides
      island, works with no media player / no GSConnect / no shell hook.
- [ ] Re-run Phase 1 acceptance on the fork build.

## Phase 4 — Only if the trial shows a need (separate commits, deferred)

- [ ] Remove/hide the macOS-bar tweak entirely (`tweaks/topBarLook.js` wiring
      in `extension.js`, switch in `prefs.js:89`, CSS `#panel.di-topbar-*`)
      instead of default-off — only if stray dconf values keep re-enabling it.
- [ ] Hide the dangerous Desktop switches (`tweak-tray-in-island`,
      `tweak-clock-right` in `prefs/desktopPage.js`) so they can't be
      fat-fingered against Top Bar Organizer.
- [ ] Horizontal island offset so an active island doesn't cover the centre
      clock (`ui/island.js` `_computeLayout` x calc) — invasive, last resort.
- [ ] Fish support for `tools/shell-hook.sh` (currently bash/zsh only);
      until then `island run <cmd>` from fish.
- [ ] Shortcut check: Super+I (AI chat) and Super+V (clipboard history,
      off by default; GNOME 50+ notification list wins anyway).

## Phase 5 — Personal release & upstream sync

- [ ] Pack locally only when needed:
      `gnome-extensions pack --extra-source=ui --extra-source=providers --extra-source=core --extra-source=tweaks --extra-source=prefs --extra-source=tools --extra-source=icons --extra-source=LICENSE`
- [ ] Sync cycle: `git fetch upstream && git merge upstream/main` into
      `personal/material-bar`; expect conflicts only in gschema defaults.
- [ ] Final state decision: leave enabled daily, or disable when unused.

## Trial log

### 2026-12-12 — Phase 0 + Phase 1 settings trial (executed)

- Phase 0 done: branch `personal/material-bar` created in
  `~/Projects/notchbar`; installed copy backed up to
  `~/Projects/notchbar-upstream-0.2.1.bak` (1.1 MB); pre-trial dconf
  saved to `~/Projects/notchbar-dconf-before-trial.txt`.
- Phase 1 applied on the installed upstream copy (no code changes):
  `tweak-macos-topbar=false`, `tweak-island-quick-settings=false`,
  `auto-hide-idle=true`, `island-style='pill'`,
  `notification-peek=false`, `mascot-enabled=false`.
- Result: `Enabled: Yes / State: ACTIVE`, settings persist across a
  disable->enable cycle, no JS errors in the journal, gnome-shell alive.
  `island run -- sleep 2` exits 0 (task provider reachable).
- Known cosmetic noise: burst of `Can't update stage views … needs an
  allocation` warnings on each enable (all within the enable second,
  not ongoing). Already seen in the pre-fork test; upstream/GNOME 51.
- Screenshot before/after: not captured — `gnome-screenshot` fails on
  this Wayland session. Bar-appearance, clock-click, media/volume
  visuals, and lock/unlock still need a manual check by the user.

### 2026-12-12 — Phase 2b island theming (executed, before Phase 2 defaults)

- Palette source: `~/.config/gtk-4.0/colors.css` (Matugen, source `#dc5312`).
  Island background chosen: `surface_container #2b1c17`.
- `stylesheet.css`: island bg/fades/topbar-glass/QS bg `#000` -> `#2b1c17`;
  borders -> `outline_variant #55433c`; text `#fff`/`rgba(255,255,255,x)` ->
  `on_surface #f9ddd3` warm equivalents (alpha-0.5 tier bumped to 0.58 for
  >=4.5:1 on the new surface: measured 4.2:1 at 0.5, 5.2:1 at 0.58);
  accent `#4da3ff`/`rgba(77,163,255,x)` -> `primary #ffb59a`, text on accent
  -> `on_primary #5b1b00` (checked pills, selected day, timer start,
  switch checked track -> `primary_container #802a00`, timer hover ->
  `primary_fixed #ffdbce`).
- `ui/islandFx.js`: `DEFAULT_GLOW` -> `[255,181,154]`, glow contrast math
  now uses `on_surface` RGB instead of pure white.
- `ui/views/dashboard/graph.js`: `normal/down` -> primary, `crit` -> error
  `#ffb4ab`, `dim`/grid whites -> on_surface.
- Verified: CSS braces balanced, JS syntax OK, `eventParse` unit test
  passes, headless GNOME 51 nested `t_island` loads ACTIVE with no
  CRITICALs after `glib-compile-schemas schemas/`. Visual check on the
  live bar still pending (requires Phase 3 symlink install).

### 2026-12-12 — Phase 2 fork defaults (executed)

- Schema defaults changed to the Phase 1 trial winners:
  `tweak-macos-topbar=false`, `tweak-island-quick-settings=false`,
  `auto-hide-idle=true`, `island-style='pill'`,
  `notification-peek=false`, `mascot-enabled=false`.
- `metadata.json`: `version-name 0.2.1+sakib.1`, url -> this fork (GPL §5a
  modified marking; LICENSE untouched).
- README: fork note + default claims updated.
- Tests: `t_macos_look` and `t_qslook` now set the keys they exercise
  explicitly instead of assuming upstream defaults.

### 2026-12-12 — Phase 3 fork install + test suite (executed, relogin pending)

- Installed dir replaced with symlink:
  `~/.local/share/gnome-shell/extensions/notchbar@snehangshu2002.github.io`
  -> `~/Projects/notchbar`. Previous real dir moved to
  `~/Projects/notchbar-installed-removed-20261212.bak` (identical to the
  Phase 0 backup). The ~/.bashrc hook and ~/.local/bin/island now resolve
  into the fork automatically.
- Main session still runs the cached upstream module until logout/login
  (info shows Version 0.2.1, not yet +sakib.1) — expected on Wayland.
  dconf trial values already match the fork defaults.
- Headless GNOME 51 nested tests on the fork: `t_island` clean,
  `t_macos_look` clean, `t_qslook` clean, `t_features` clean (clean
  disable leaves 0 island actors). `t_banner`: 6x `TRAY NOT HIDDEN`
  timeouts — reproduced identically (6x) on unmodified upstream 5a16e19
  in a clean worktree, so pre-existing on this headless 51.2 setup,
  not a fork regression.
- Pending manual after relogin: themed island visual check, lock/unlock,
  media/volume live check.

### 2026-12-12 — Relogin verification (fork live)

- After logout/login the fork loads in the main session:
  `Version: 0.2.1+sakib.1`, `State: ACTIVE`, URL = fork.
- New-shell journal: no JS errors; live disable->enable cycle clean.
  (Old shell logged one `this._settings is null` JS ERROR during
  logout teardown at 21:55 — upstream code, session ending anyway;
  watch for recurrence at next logout.)
- `auto-hide-idle` was found explicitly `false` after relogin
  (trial value was true); restored to true. Cause unknown — possibly
  a prefs toggle; fork default is now true regardless.
- Themed task demo (`island run`) and notification-peek demo fired
  successfully in the live session. Visual theme check is manual
  (Shell Screenshot DBus is AccessDenied in the real session).

### 2026-12-12 — Pill position: below the panel (top-margin 38)

Upstream design intends the island to replace the centre clock
(`tweaks/topBar.js`: clock at top centre "exactly where the island is").
For this bar that is wrong permanently; `auto-hide-idle` already kept
the clock visible at rest, but activities at `top-margin=6` still
covered it transiently. Material-Gnome panel is 30px tall (+2px top
margin), so fork pill default is now `top-margin=38`: the pill floats
just below the panel and never covers the centre clock. Tradeoff: it
briefly overlays window tops instead. Live dconf set to 38 and demoed
(task + peek); schema default updated to match.

### 2026-12-12 — Reverted below-panel pill; dynamic clock hide instead

User decision: `top-margin` back to 6 (live + schema default). New fork
setting `tweak-hide-clock-when-island` (default true): TopBarTweaks hides
the centre clock via ForcedHide while `!island.hidden`, restored when the
island fades out; driven from `_applyState`. Permanent `tweak-hide-clock`
still wins if both are on. Prefs switch added on the Desktop page.

### 2026-12-12 — Dynamic clock-hide verified; nested-test correction

- New `tests/nested/t_clockwhen.sh`: 6/6 PASS (idle visible, shown
  hidden, collapsed restored, setting-off respected, re-enable hides,
  disable restores). Two bugs found+fixed by it: `_tweaks` is an array
  (named `_topBarTweaks` reference added) and `setShown` must respect
  the tweak's enabled state.
- Correction to the Phase 3 log: nested runs without
  `DI_NO_VERSION_CHECK=1` had Eval silently blocked (test helper
  declares Shell 46 only), so ev-driven checks were no-ops on this
  host. Re-run properly with the flag: `t_clockwhen`, `t_island`,
  `t_macos_look`, `t_features`, `t_banner`, `t_qslook` all pass with
  0 NOT ACTIVE / 0 JS ERRORs — including `t_banner` (0x TRAY NOT
  HIDDEN; the earlier timeouts were the blocked-Eval artifact, on
  upstream too).
- Live session needs one more relogin to load the new code+schema.

### 2026-12-12 — Re-theme script; desktop palette had already changed

- Answer to "does it change colour when theme changes": no — fork palette
  was hardcoded. Added `tools/apply-material-palette.sh`: reads Matugen
  tokens from `~/.config/gtk-4.0/colors.css`, rewrites fork hexes in
  `stylesheet.css` + `ui/islandFx.js` + `graph.js` (placeholder pass,
  no collision), prints pair contrasts, and self-updates its OLD_*
  constants so repeat runs stay correct. Verified idempotent.
- Discovery on first run: the desktop palette itself had changed today
  (Matugen source `#dc5312` orange -> `#2d4c4d` teal), so the island was
  mismatched. Script re-themed it: surface_container `#1e2020`,
  primary `#accdce`, on_surface `#e3e2e2`. Headless `t_island` passes.
- Live session needs a relogin to load the teal CSS/JS. Future palette
  changes: run the script, commit, relogin.

### 2026-12-13 — Notifications in the notch (peek default on)

User decision: use the island peek instead of the stock GNOME banner.
Live dconf `notification-peek=true` and fork schema default flipped
false->true. Upstream fallbacks remain by design: CRITICAL
notifications, fullscreen windows, and hidden-island cases still use
GNOME's banner. With peek on, the island showing also hides the centre
clock (dynamic clock-hide, after relogin).

### 2026-12-13 — Palette changed again; re-themed via script

Desktop palette changed at 00:24 (Matugen source `#0f1d30`, blue-grey)
while the fork still carried the teal `#accdce` palette — island
correctly did not follow on its own (static hexes by design). Ran
`tools/apply-material-palette.sh`: surface `#1f1f21`, primary
`#b9c7e1`; idempotent on re-run, nested `t_island` passes. Live
session picks it up at next relogin.

### 2026-12-13 — All notifications peek (critical / GSConnect / fullscreen)

User decision: the three upstream GNOME-banner fallbacks should use
the notch too. Removed the GSConnect source exclusion and the
CRITICAL urgency exclusion in `providers/notifications.js` (OTP still
preempts by priority/registration order), removed the fullscreen
clause in `extension.js` `canReplaceBanner`, and set
`trackFullscreen: false` on island/notch ears/reveal edge so the
island actually renders above fullscreen windows. GNOME banner remains
only when the island cannot peek (hidden, shelf drag, higher-priority
activity). Side effect: island OSD now also shows over fullscreen.

### 2026-12-13 — Shell-aligned surfaces (script v2)

Aligned island tokens with Material-Gnome shell widgets (same Matugen
generation): popup-menu surface = `surface_container` (already the
island bg/border/accent match), QS unchecked toggles + panel hover =
`surface_container_high`. Converted 17 card/button selectors
(dashboard notif/timer/weather/cards, entries, media chips) from
translucent `on_surface` washes to solid `surface_container_high`,
softened island shadow to the shell popup shadow
(`0 8px 16px rgba(0,0,0,.3)`). Script gained the
`surface_container_high` token (round-trip tested with a synthetic
palette). Palette at time of writing: green `#396f3b` source —
desktop changed again at 08:45, script re-applied. Nested
`t_island`/`t_dashboard` pass.

### 2026-12-13 — Live palette watcher replaces the script

User asked again why colours do not follow Matugen changes; the
script+relogin loop was the friction. `ui/materialPalette.js` now
reads `~/.config/gtk-4.0/colors.css` at enable, rewrites the static
stylesheet hexes in memory, and loads the result as an override
stylesheet; a Gio file monitor (300ms debounce) reapplies live on
palette changes — no script, no relogin. GNOME 51 `St.Theme` has no
from-data loader, so the override goes through a cache file
(`load_stylesheet(GFile)`), and custom sheets lose to the extension
sheet at equal specificity, so every `.di-` class is doubled in the
generated CSS (verified in a headless probe). Graph/glow JS colours
update in place. `tools/apply-material-palette.sh` deleted; static
stylesheet hexes (green palette) remain the fallback. New
`t_materialpalette` nested test: synthetic palette applies at enable
and again after a file edit, no relogin. Regression suite
(`t_island`, `t_banner`, `t_features`, `t_clockwhen`) passes.

### 2026-12-13 — Upstream sync to v0.3.0

Merged upstream/main (8 commits: terminal prompts in the island,
Clipboard merged into Shelf, codebase simplification, GitHub-only
releases). Conflicts in README/extension.js/metadata.json/
providers/notifications.js/stylesheet.css resolved keeping fork
semantics (defaults, peek-everything, clock-hide wiring, material
palette) on upstream's new structure; version -> `0.3.0+sakib.1`.
New upstream prompt/shelf CSS converted to the fork palette
(on-primary text on primary buttons, solid
surface_container_high cards). Schema auto-merged (fork defaults +
upstream prompt keys). Regression with Eval enabled:
`t_island`, `t_banner`, `t_features`, `t_dashboard`,
`t_clockwhen`, `t_materialpalette` all pass, 0 JS errors. Live
session needs a relogin to load 0.3.0.

## Open decisions

- D1 `notification-peek`: resolved 2026-12-13 — ON (island instead of stock banner).
- D2 Idle pill: auto-hide (recommended) vs always-on mascot/time pill.
- D3 Style: floating pill (recommended) vs notch.
- D4 Mascot: off (recommended, Material look) vs keep pixel mascot.
- D5 Fish shell hook: defer vs add in Phase 4.
