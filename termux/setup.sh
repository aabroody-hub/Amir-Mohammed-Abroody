#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

REPO="$HOME/wwgd"
cd "$REPO/server"

echo "Neon database setup"
echo "Paste the complete Pooled connection string when asked."
while true; do
  read -r -s -p "DATABASE_URL: " DATABASE_URL
  echo
  if [ -z "$DATABASE_URL" ]; then
    echo "The connection string is empty. Try again."
    continue
  fi
  if node -e 'const u=new URL(process.argv[1]); if (!["postgres:","postgresql:"].includes(u.protocol) || !u.hostname.endsWith(".neon.tech")) process.exit(1)' "$DATABASE_URL" 2>/dev/null; then
    break
  fi
  echo "That does not look like a valid Neon PostgreSQL URL. Copy it again from Neon > Connect > Pooled connection."
done

# Keep the existing admin bootstrap key if setup has already created one.
ADMIN_BOOTSTRAP_KEY=""
JWT_SECRET=""
if [ -f .env ]; then
  ADMIN_BOOTSTRAP_KEY="$(node -e 'const d=require("dotenv").config().parsed||{}; process.stdout.write(d.ADMIN_BOOTSTRAP_KEY||"")')"
  JWT_SECRET="$(node -e 'const d=require("dotenv").config().parsed||{}; process.stdout.write(d.JWT_SECRET||"")')"
fi

if [ -z "$ADMIN_BOOTSTRAP_KEY" ]; then
  echo "Choose a private one-time administrator bootstrap code."
  read -r -s -p "ADMIN_BOOTSTRAP_KEY: " ADMIN_BOOTSTRAP_KEY
  echo
  if [ -z "$ADMIN_BOOTSTRAP_KEY" ]; then
    echo "ADMIN_BOOTSTRAP_KEY cannot be empty."
    exit 1
  fi
fi

if [ -z "$JWT_SECRET" ]; then
  JWT_SECRET="$(openssl rand -hex 32)"
fi

umask 077
printf 'DATABASE_URL="%s"\nJWT_SECRET="%s"\nADMIN_BOOTSTRAP_KEY="%s"\nPORT=3000\nHOST=127.0.0.1\nNODE_ENV=production\n' "$DATABASE_URL" "$JWT_SECRET" "$ADMIN_BOOTSTRAP_KEY" > .env
chmod 600 .env
unset DATABASE_URL ADMIN_BOOTSTRAP_KEY JWT_SECRET

echo "Checking database connection and initializing the 30 countries..."
npm run db:init

echo
echo "Setup completed. Private settings are saved in server/.env"
echo "Start the game server with: bash ~/wwgd/termux/start-server.sh"
