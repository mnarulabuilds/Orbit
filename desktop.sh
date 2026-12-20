#!/bin/sh
set -eu
openbox &
x11vnc -display "$DISPLAY" -localhost -forever -shared -nopw -rfbport 5900 &
websockify --web=/usr/share/novnc 6080 127.0.0.1:5900 &
exec dbus-run-session -- ./node_modules/.bin/electron . --disable-gpu
