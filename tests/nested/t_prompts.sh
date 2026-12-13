# Prompts: Ask() over D-Bus is held until it is answered in the island; queueing, "answer in
# terminal", a vanished caller, the timeout, password gating, keyboard focus, clean teardown and
# no prompt text in the log.
#   env -u DISPLAY -u WAYLAND_DISPLAY tests/nested/run.sh tests/nested/t_prompts.sh
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const p=e._views?.prompt;'
DEST=io.github.snehangshu2002.DynamicIsland
OP=/io/github/snehangshu2002/DynamicIsland/Prompts
ask() { gdbus call --session --timeout 120 -d $DEST -o $OP -m $DEST.Prompts.Ask "$@"; }
state="$X JSON.stringify({shown:e._activeView===p, exp:e._isExpanded(), title:p._title.text, source:p._source.text, count:p._count.text, prompts:e._queue.all.filter(a=>a.source==='prompts').length})"
ev "JSON.stringify({modalAtStart: Main.modalCount})"
gnome-extensions enable $U; wait_active; sleep 1

echo "-- off by default: answered=false at once"
ask confirm "Run it?" "" "@as []" "@a{sv} {}"

ev "$X e._settings.set_boolean('enable-prompts', true); 'ok'" >/dev/null
echo "-- confirm: held until Allow is clicked (expect shown, Claude Code, (true, 'Allow'))"
ask confirm "Allow Bash?" "rm -rf build" "@as []" "{'source': <'Claude Code'>, 'cwd': <'~/proj'>}" > $T/a1 &
sleep 1.5
ev "$state"
ev "$X JSON.stringify({body:p._body.text, where:p._where.text, size:p.expandedSize})"
ev "$X p._controls.actor.get_child_at_index(2).emit('clicked', 1); 'ok'" >/dev/null; sleep 1
cat $T/a1

echo "-- two choice prompts queue (1 of 2); pick Vue, then the second goes to the terminal"
ask choice "Framework?" "" "['React', 'Vue']" "@a{sv} {}" > $T/a2 &
sleep 0.5
ask choice "Database?" "" "['pg', 'sqlite']" "@a{sv} {}" > $T/a3 &
sleep 1.5
ev "$state"
ev "$X p._controls.actor.get_child_at_index(0).get_child_at_index(1).emit('clicked', 1); 'ok'" >/dev/null; sleep 1
ev "$state"
ev "$X p._skip.emit('clicked', 1); 'ok'" >/dev/null; sleep 1
cat $T/a2 $T/a3
ev "$state"

echo "-- multi-select: two picks joined with a comma"
ask choice "Which?" "" "['a', 'b', 'c']" "{'multi': <true>}" > $T/a4 &
sleep 1.5
ev "$X const rows=p._controls.actor; rows.get_child_at_index(0).get_child_at_index(0).emit('clicked', 1); rows.get_child_at_index(0).get_child_at_index(2).emit('clicked', 1); rows.get_child_at_index(1).get_child_at_index(1).emit('clicked', 1); 'ok'" >/dev/null; sleep 1
cat $T/a4

echo "-- caller killed: prompt removed (expect prompts 0)"
gdbus call --session --timeout 120 -d $DEST -o $OP -m $DEST.Prompts.Ask confirm "Killed?" "" "@as []" "@a{sv} {}" > /dev/null 2>&1 &
K=$!; sleep 1.5
ev "$state"; kill $K; sleep 1
ev "$state"

echo "-- secrets: refused while passwords are off, and from any program but the helper"
ask secret "Password for sudo" "" "@as []" "@a{sv} {}"
ev "$X e._settings.set_boolean('prompt-allow-passwords', true); e._settings.set_string('ask-helper-path', '/nonexistent/notchbar-ask'); 'ok'" >/dev/null
ask secret "Password for sudo" "" "@as []" "@a{sv} {}"
echo "-- with gdbus as the allowed helper: shown, typed, sent; the field is cleared"
ev "$X e._settings.set_string('ask-helper-path', '$(command -v gdbus)'); 'ok'" >/dev/null
ask secret "Password for sudo" "" "@as []" "{'source': <'sudo'>, 'requester': <'r1'>}" > $T/a5 &
sleep 1.5
ev "$state"
echo "   focus: grab taken only when asked, key focus in the field"
ev "$X JSON.stringify({grabBefore: Boolean(e._grab)})"
ev "$X e._focusPrompt(); const ent=p._controls.actor.get_child_at_index(0); JSON.stringify({grab: Boolean(e._grab), focus: global.stage.get_key_focus()===ent.clutter_text})"
ev "$X const ent=p._controls.actor.get_child_at_index(0); ent.text='hunter2'; ent.clutter_text.emit('activate'); String(ent.text)"
sleep 1; cat $T/a5
ev "$X JSON.stringify({grabAfter: Boolean(e._grab)})"
echo "-- sudo asks again (wrong password): retry title"
ask secret "Password for sudo" "" "@as []" "{'source': <'sudo'>, 'requester': <'r1'>}" > $T/a6 &
sleep 1.5
ev "$X p._title.text"
ev "$X p._skip.emit('clicked', 1); 'ok'" >/dev/null; sleep 1; cat $T/a6

HELPER="$PWD/helper/target/release/notchbar-ask"
if [ -x "$HELPER" ]; then
  echo "-- real helper: ask mode prints the clicked choice (expect deploy, exit 0)"
  ( "$HELPER" ask "Deploy now?" deploy wait > $T/h1; echo "exit=$?" >> $T/h1 ) &
  sleep 2; ev "$state"
  ev "$X p._controls.actor.get_child_at_index(0).get_child_at_index(0).emit('clicked', 1); 'ok'" >/dev/null; sleep 1.5; cat $T/h1
  echo "-- real helper: askpass secret, only from the helper path (expect hunter2, exit 0)"
  ev "$X e._settings.set_string('ask-helper-path', '$HELPER'); 'ok'" >/dev/null
  ( "$HELPER" "[sudo] password for u: " < /dev/null > $T/h2; echo "exit=$?" >> $T/h2 ) &
  sleep 2; ev "$state"
  ev "$X const ent=p._controls.actor.get_child_at_index(0); ent.text='hunter2'; ent.clutter_text.emit('activate'); 'ok'" >/dev/null; sleep 1.5; cat $T/h2
  echo "-- real helper: claude-hook PermissionRequest -> allow JSON"
  echo '{"hook_event_name":"PermissionRequest","session_id":"s1","cwd":"/tmp","tool_name":"Bash","tool_input":{"command":"make test"}}' | "$HELPER" claude-hook > $T/h3 &
  sleep 2; ev "$X JSON.stringify({title:p._title.text, body:p._body.text, source:p._source.text})"
  ev "$X p._controls.actor.get_child_at_index(2).emit('clicked', 1); 'ok'" >/dev/null; sleep 1.5; cat $T/h3
  echo "-- real helper: claude-hook AskUserQuestion -> answers in updatedInput"
  echo '{"hook_event_name":"PreToolUse","session_id":"s1","cwd":"/tmp","tool_name":"AskUserQuestion","tool_input":{"questions":[{"question":"Which DB?","header":"Database","options":[{"label":"Postgres","description":"x"},{"label":"SQLite","description":"y"}],"multiSelect":false}]}}' | "$HELPER" claude-hook > $T/h4 &
  sleep 2; ev "$X p._controls.actor.get_child_at_index(0).get_child_at_index(1).emit('clicked', 1); 'ok'" >/dev/null; sleep 1.5; cat $T/h4
  echo "-- real helper: hook with no answer prints nothing (Answer in terminal)"
  echo '{"hook_event_name":"PermissionRequest","tool_name":"Bash","tool_input":{"command":"ls"}}' | "$HELPER" claude-hook > $T/h5 &
  sleep 2; ev "$X p._skip.emit('clicked', 1); 'ok'" >/dev/null; sleep 1.5; echo "bytes=$(wc -c < $T/h5)"
  echo "-- real helper: watchdog timeout removes the prompt (NOTCHBAR_ASK_TIMEOUT=3)"
  NOTCHBAR_ASK_TIMEOUT=3 "$HELPER" ask "Short?" a b > /dev/null; echo "exit=$?"; sleep 1; ev "$state"
else
  echo "-- SKIP real helper (build helper/ first)"
fi

echo "-- asking window focused: stays in it; focusing it later hands the question back"
ev "$X const pv=e._prompts._provider; global._diFocus=pv._askerFocused; pv._askerFocused=()=>true; 'ok'" >/dev/null
ask confirm "Focused?" "" "@as []" "@a{sv} {}"
ev "$X const pv=e._prompts._provider; pv._askerFocused=()=>false; 'ok'" >/dev/null
ask confirm "Later?" "" "@as []" "@a{sv} {}" > $T/f1 &
sleep 1.5; ev "$state"
ev "$X const pv=e._prompts._provider; pv._askerFocused=()=>true; pv._onFocusChanged(); pv._askerFocused=global._diFocus; 'ok'" >/dev/null; sleep 1
cat $T/f1; ev "$state"
echo "   the real check: no focused window in the headless shell -> false"
ev "$X String(e._prompts._provider._askerFocused([1, 2, 3]))"

echo "-- timeout: no answer -> (false, '')"
ev "$X e._settings.set_int('prompt-timeout-sec', 10); 'ok'" >/dev/null
ask confirm "Slow?" "" "@as []" "@a{sv} {}" > $T/a7 &
sleep 12; cat $T/a7

echo "-- turning prompts off lets a waiting caller go"
ask confirm "Off?" "" "@as []" "@a{sv} {}" > $T/a8 &
sleep 1.5; ev "$X e._settings.set_boolean('enable-prompts', false); 'ok'" >/dev/null; sleep 1; cat $T/a8

echo "-- disable while waiting: caller released, object gone, no island actors"
ev "$X e._settings.set_boolean('enable-prompts', true); 'ok'" >/dev/null
ask confirm "Disable?" "" "@as []" "@a{sv} {}" > $T/a9 &
sleep 1.5
gnome-extensions disable $U; sleep 1.5
cat $T/a9
ask confirm "Gone?" "" "@as []" "@a{sv} {}" 2>&1 | head -1 | cut -c1-80
ev "JSON.stringify({islands:Main.layoutManager.uiGroup.get_children().filter(a=>a.style_class?.startsWith('di-island')).length, modal: Main.modalCount})"
echo "-- enable/disable cycles"
for i in 1 2; do gnome-extensions enable $U; wait_active; sleep 0.5; gnome-extensions disable $U; sleep 0.5; done
gnome-extensions enable $U; wait_active; sleep 0.5
echo "-- no prompt text in the log"
grep -c "hunter2\|rm -rf build\|Framework\|Database" "$LOG" || true
