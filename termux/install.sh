#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

echo "Updating Termux packages..."
pkg update -y
pkg install -y git nodejs-lts cloudflared openssl-tool

REPO="$HOME/wwgd"
if [ -d "$REPO/.git" ]; then
  echo "Updating existing game repository..."
  git -C "$REPO" pull --ff-only
else
  echo "Downloading WORLD WAR: GLOBAL DOMINION..."
  git clone https://github.com/aabroody-hub/Amir-Mohammed-Abroody.git "$REPO"
fi

cd "$REPO/server"
npm install
echo
echo "Installation finished."
echo "Next run: bash ~/wwgd/termux/setup.sh"
