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

**2. GitHub secrets.** Settings → Secrets and variables → Actions:

| Secret | Value |
|---|---|
| `SERVER_HOST` | The VPS's IP |
| `SERVER_USER` | The SSH login GitHub uses |
| `SERVER_SSH_KEY` | The private key for that login |
| `SERVER_PORT` | Only if SSH is not on port 22 |

**3. Server, once.** Copy `deploy/setup.sh` to the VPS (Ubuntu or Debian) and run it, naming the same login:

    sudo bash setup.sh scribble.vedafoundry.com <SERVER_USER>

The server's public fingerprint is pinned in `deploy/known_hosts`. Replace it if you move to a new server.

**4. Deploy.** This folder is the root of the repository. Push to `main`, or run the action by hand.

The game listens on 127.0.0.1:5060 and Nginx passes the subdomain to it. Browsers refuse to open port 5060
directly (it is reserved for phone calls), so always use the domain.

Logs on the server: `journalctl -u scribble -f`
