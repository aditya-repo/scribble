#!/usr/bin/env bash
# One-time server setup for Ubuntu or Debian. Safe to run again.
#
#   sudo bash setup.sh <domain> "<deploy public key>" [email for certificate notices]
#
# It adds one Nginx site and one service. It does not change other sites.
set -euo pipefail

DOMAIN="${1:-}"
PUBKEY="${2:-}"
EMAIL="${3:-}"
NAME=scribble
PORT=5060
HOME_DIR=/opt/$NAME

die() { echo "Stopped: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run this with sudo."
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]+$ ]] || die "the first argument must be the domain."
[[ "$PUBKEY" =~ ^(ssh-ed25519|ssh-rsa|ecdsa-sha2-[a-z0-9-]+)\ [A-Za-z0-9+/=]+ ]] || die "the second argument must be the PUBLIC key, in quotes."
command -v apt-get >/dev/null || die "this script needs Ubuntu or Debian."

# Look before changing anything: another web server or app may be in the way.
listener() { ss -H -ltnp "sport = :$1" 2>/dev/null; }
for p in 80 443; do
  if [ -n "$(listener $p)" ] && ! listener $p | grep -q '"nginx"'; then
    listener $p
    die "port $p is used by something other than Nginx. Nothing was changed."
  fi
done
if [ -n "$(listener $PORT)" ] && ! systemctl is-active --quiet $NAME; then
  die "port $PORT is already used by another program. Nothing was changed."
fi

apt-get update -q
apt-get install -y -q nginx rsync curl ca-certificates certbot python3-certbot-nginx

major=$(/usr/bin/node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" = 0 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -q nodejs
elif [ "$major" -lt 20 ]; then
  die "Node $major is installed and the game needs 20 or newer. Upgrade it first, checking that your other apps still work."
fi

# The game's own user: GitHub copies files as this user and the game runs as it. It has no admin rights.
id $NAME >/dev/null 2>&1 || useradd --system --create-home --home-dir $HOME_DIR --shell /bin/bash $NAME
install -d -o $NAME -g $NAME -m 755 $HOME_DIR $HOME_DIR/app
install -d -o $NAME -g $NAME -m 700 $HOME_DIR/.ssh
touch $HOME_DIR/.ssh/authorized_keys
grep -qF "$PUBKEY" $HOME_DIR/.ssh/authorized_keys || echo "restrict $PUBKEY" >> $HOME_DIR/.ssh/authorized_keys
chown $NAME:$NAME $HOME_DIR/.ssh/authorized_keys
chmod 600 $HOME_DIR/.ssh/authorized_keys

cat > /etc/systemd/system/$NAME.service <<UNIT
[Unit]
Description=Scribble drawing game
After=network.target

[Service]
User=$NAME
WorkingDirectory=$HOME_DIR/app
Environment=NODE_ENV=production HOST=127.0.0.1 PORT=$PORT
ExecStart=/usr/bin/node server/index.js
Restart=always
RestartSec=2
MemoryMax=512M
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable $NAME

# The only admin command the deploy user may run.
echo "$NAME ALL=(root) NOPASSWD: $(command -v systemctl) restart $NAME" > /etc/sudoers.d/$NAME
chmod 440 /etc/sudoers.d/$NAME
visudo -cf /etc/sudoers.d/$NAME >/dev/null

SITE=/etc/nginx/sites-available/$DOMAIN
# A site for this name may exist already. Leave it as it is: a second one would be ignored by Nginx.
OTHER=$({ grep -RlE "server_name[^;]*[[:space:]]${DOMAIN//./\\.}([[:space:];]|$)" /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null || true; } | grep -vF "/$DOMAIN" | head -1 || true)
if [ -n "$OTHER" ]; then
  echo "NOTE: $OTHER already handles $DOMAIN, so no site was added."
  echo "      Its location block must pass to http://127.0.0.1:$PORT and forward the Upgrade and Connection headers."
elif [ ! -e "$SITE" ]; then
  cat > "$SITE" <<NGINX
map \$http_upgrade \$scribble_connection {
    default upgrade;
    ''      close;
}
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$scribble_connection;
        proxy_read_timeout 90s;
    }
}
NGINX
  ln -sf "$SITE" /etc/nginx/sites-enabled/
fi
if ! nginx -t; then
  rm -f "/etc/nginx/sites-enabled/$DOMAIN"
  die "Nginx refused the new site, so it was switched off again."
fi
systemctl enable --now nginx
systemctl reload nginx

if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then ufw allow 'Nginx Full'; fi

if [ -n "$EMAIL" ]; then who=(-m "$EMAIL"); else who=(--register-unsafely-without-email); fi
if certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect "${who[@]}"; then
  echo "HTTPS is on."
else
  echo "No certificate yet. Point $DOMAIN at this server, then run this script again."
fi

echo
echo "Server is ready. Next, run the deploy in GitHub."
echo "Value for the SERVER_KNOWN_HOSTS secret:"
awk '{print "SERVER_HOST_HERE", $1, $2}' /etc/ssh/ssh_host_ed25519_key.pub
