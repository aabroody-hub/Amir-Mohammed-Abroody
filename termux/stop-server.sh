#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
pkill -TERM -f "node server.js" || true
echo "A stop signal was sent to the game server."
