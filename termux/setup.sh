#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

REPO="$HOME/wwgd"
cd "$REPO/server"

if [ ! -f .env ]; then
  echo "Enter the PostgreSQL connection string from your Neon project."
  read -r -s -p "DATABASE_URL: " DATABASE_URL
  echo
  if [ -z "$DATABASE_URL" ]; then
    echo "DATABASE_URL cannot be empty."
    exit 1
  fi

  echo "Enter the one-time administrator bootstrap code you chose."
  echo "It will be stored only in server/.env on this phone."
  read -r -s -p "ADMIN_BOOTSTRAP_KEY: " ADMIN_BOOTSTRAP_KEY
  echo
  if [ -z "$ADMIN_BOOTSTRAP_KEY" ]; then
    echo "ADMIN_BOOTSTRAP_KEY cannot be empty."
    exit 1
  fi

  JWT_SECRET="$(openssl rand -hex 32)"
  printf 'DATABASE_URL="%s"\nJWT_SECRET="%s"\nADMIN_BOOTSTRAP_KEY="%s"\nPORT=3000\nHOST=127.0.0.1\nNODE_ENV=production\n' "$DATABASE_URL" "$JWT_SECRET" "$ADMIN_BOOTSTRAP_KEY" > .env
  chmod 600 .env
  unset DATABASE_URL ADMIN_BOOTSTRAP_KEY JWT_SECRET
else
  echo "Using existing private server/.env settings."
fi

echo "Initializing PostgreSQL schema and the 30 game countries..."
npm run db:init

echo
echo "Private settings saved in server/.env"
echo "The .env file is excluded from Git."
echo "Start the game server with: bash ~/wwgd/termux/start-server.sh"
