# Fork: tweak-hide-clock-when-island hides the centre clock only while the island is shown.
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj;'
OUT=$T/clockvals.txt
writeclock() {
  ev "imports.gi.GLib.file_set_contents('$OUT', String(Main.panel.statusArea.dateMenu.container.visible))" >/dev/null
  sleep 0.5
}
check() {
  writeclock
  local got label="$1" want="$2"
  got=$(cat "$OUT" 2>/dev/null)
  if [ "$got" = "$want" ]; then echo "PASS $label (clock=$got)"; else echo "FAIL $label want=$want got=$got"; fi
}
gnome-extensions enable $U; wait_active; sleep 2
check "idle clock visible" true
ev "$X e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 0.5
check "shown clock hidden" false
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 0.5
check "collapsed clock back" true
ev "$X e._settings.set_boolean('tweak-hide-clock-when-island', false); e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 0.5
check "setting-off clock visible" true
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 0.3
ev "$X e._settings.set_boolean('tweak-hide-clock-when-island', true); e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 0.5
check "re-enabled clock hidden" false
gnome-extensions disable $U; sleep 0.5
check "disable restores clock" true
