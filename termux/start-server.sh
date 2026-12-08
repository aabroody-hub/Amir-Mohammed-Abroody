#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
cd "$HOME/wwgd/server"
if [ ! -f .env ]; then
  echo "Configuration is missing. Run: bash ~/wwgd/termux/setup.sh"
  exit 1
fi
echo "Starting WORLD WAR: GLOBAL DOMINION API on port 3000..."
echo "Keep this Termux session running. Press Ctrl+C to stop the server."
npm start
