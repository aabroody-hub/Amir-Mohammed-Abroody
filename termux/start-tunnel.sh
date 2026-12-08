#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
if ! command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared is not installed. Run: pkg install cloudflared"
  exit 1
fi
echo "Creating a temporary public game URL..."
echo "Keep this Termux session running and share the https://...trycloudflare.com URL."
cloudflared tunnel --url http://127.0.0.1:3000
