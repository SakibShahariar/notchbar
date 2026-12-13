# Fork: live Matugen palette — island bg follows colors.css at enable and
# again when the file changes, with no relogin (file monitor + override CSS).
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj;'
mkdir -p "$XDG_CONFIG_HOME/gtk-4.0"
cat > "$XDG_CONFIG_HOME/gtk-4.0/colors.css" <<'EOF'
:root {
  --surface_container: #202228;
  --surface_container_high: #2c2f36;
  --on_surface: #e8e8ec;
  --primary: #ff8800;
  --on_primary: #402800;
  --outline_variant: #555a63;
  --primary_container: #7a4300;
  --primary_fixed: #ffd9ae;
  --error: #ffb4ab;
}
EOF
waitbg() {
  local want="$1" got="" raw=""
  for i in $(seq 40); do
    raw=$(ev "$X imports.gi.GLib.file_set_contents('$T/bg.txt', String(e._island.get_theme_node().get_background_color().red))")
    [ $i = 1 ] && echo "probe ev raw: $raw"
    got=$(cat "$T/bg.txt" 2>/dev/null)
    [ "$got" = "$want" ] && { echo "PASS island bg red=$want"; return; }
    sleep 0.5
  done
  echo "FAIL island bg want red=$want got=$got"
}
gnome-extensions enable $U; wait_active; sleep 1
echo "-- synthetic palette #202228 applied at enable (red=32)"
waitbg 32
echo "-- palette file changes: watcher reapplies live (red=64)"
sed -i 's/--surface_container: #202228;/--surface_container: #404a56;/' "$XDG_CONFIG_HOME/gtk-4.0/colors.css"
waitbg 64
echo "-- disable: no errors, override unloaded"
gnome-extensions disable $U; sleep 0.5
ev "String(Main.extensionManager.lookup('notchbar@snehangshu2002.github.io').stateObj)" >/dev/null
echo "done"
