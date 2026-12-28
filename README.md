# Squiggle Party

A multiplayer draw-and-guess game. Node.js and WebSockets, no build step, no database.

    npm install
    npm start        # http://localhost:3000
    npm test

- `server/room.js`: rules, scoring, chat. Times are at the top.
- `server/words.js`: word packs.
- `public/`: the page.

Rooms live in memory, so a restart or deploy ends games in progress. Run one copy of the server.

## Deploy to scribble.vedafoundry.com

**1. DNS.** In Cloudflare, add an `A` record: name `scribble`, content = the VPS's IP, proxy status **DNS only**.

**2. A key used only for deploys.** On your computer, with no passphrase:

    ssh-keygen -t ed25519 -f scribble_deploy -C scribble-deploy

**3. Server, once.** Copy `deploy/setup.sh` to the VPS (Ubuntu or Debian) and run it with the *public* key:

    sudo bash setup.sh scribble.vedafoundry.com "ssh-ed25519 AAAA... scribble-deploy" you@example.com

**4. GitHub secrets.** Settings → Secrets and variables → Actions:

| Secret | Value |
|---|---|
| `SERVER_HOST` | The VPS's IP |
| `SERVER_USER` | `scribble` (created by the setup script) |
| `SERVER_SSH_KEY` | All of the private file `scribble_deploy` |
| `SERVER_KNOWN_HOSTS` | The line the setup script prints, with `SERVER_HOST_HERE` replaced by `SERVER_HOST`'s value |
| `SERVER_PORT` | Only if SSH is not on port 22 |

**5. Deploy.** This folder is the root of the repository. Push to `main`, or run the action by hand. Then delete the private key file from your computer, or keep it somewhere safe.

The game listens on 127.0.0.1:5060 and Nginx passes the subdomain to it. Browsers refuse to open port 5060
directly (it is reserved for phone calls), so always use the domain.

Logs on the server: `journalctl -u scribble -f`
