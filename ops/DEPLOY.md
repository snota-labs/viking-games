# Deploy

Run from the repo checkout on the target host after merging to `main`.

## Bot GitHub PAT

Give the dedicated non-Owner bot GitHub account `Write` access on `snota-labs/viking-games` and generate a fine-grained PAT scoped strictly to `snota-labs/viking-games` (`Contents`, `Pull requests` and `Actions` read/write, keeping `Workflows`, `Variables`, `Secrets` and `Administration` at no access).

An org Owner must then approve the pending token request at `https://github.com/organizations/snota-labs/settings/personal-access-token-requests` while signed in as an Owner (opening that URL as the non-Owner bot account returns `404`, and `git push` fails with HTTP `403` until approved).

1. Prepare root-only secrets:
   ```bash
   sudo install -d -m 0700 -o root -g root /etc/viking-ops
   test -f /etc/viking-ops/gemini_api_key || sudo install -m 0600 -o root -g root /dev/null /etc/viking-ops/gemini_api_key
   ```
   Put the raw Gemini API key in `/etc/viking-ops/gemini_api_key` (`0600 root:root`) and optional alert env vars (`VIKING_ALERT_WEBHOOK_URL` or `VIKING_ALERT_CMD`) in `/etc/viking-ops/secrets.env` (`0600 root:root`).

2. Create the unprivileged collector account and shared inbox group:
   ```bash
   id viking-collector >/dev/null 2>&1 || sudo useradd --system --no-create-home --shell /usr/sbin/nologin viking-collector
   getent group viking-inbox >/dev/null 2>&1 || sudo groupadd --system viking-inbox
   sudo usermod -aG viking-inbox viking-collector
   sudo usermod -aG viking-inbox viking-bot
   ```

3. Create runtime directories with least-privilege modes:
   ```bash
   sudo install -d -m 0750 -o root -g viking-collector /opt/viking-ops
   sudo install -d -m 0700 -o root -g root /opt/viking-ops/prompts
   sudo install -d -m 0700 -o root -g root /var/lib/viking-loop
   sudo install -d -m 0750 -o root -g "$(id -gn)" /var/log/viking-bot
   sudo install -d -m 2770 -o root -g viking-inbox /var/lib/viking-inbox /var/lib/viking-inbox/pending /var/lib/viking-inbox/done /var/lib/viking-inbox/failed
   ```

4. Install ops scripts, loop prompts and immutable bot rules with explicit modes:
   ```bash
   sudo install -m 0700 -o root -g root ops/viking-loop.py /opt/viking-ops/viking-loop.py
   sudo install -m 0750 -o root -g viking-collector ops/collector.py /opt/viking-ops/collector.py
   sudo install -m 0600 -o root -g root ops/prompts/feedback.md /opt/viking-ops/prompts/feedback.md
   sudo install -m 0600 -o root -g root ops/prompts/improve.md /opt/viking-ops/prompts/improve.md
   sudo install -m 0600 -o root -g root ops/prompts/meta.md /opt/viking-ops/prompts/meta.md
   sudo -u viking-bot mkdir -p /home/viking-bot/.gemini
   sudo chattr -i /home/viking-bot/.gemini/GEMINI.md 2>/dev/null || true
   sudo install -m 0444 -o root -g root ops/BOT.md /home/viking-bot/.gemini/GEMINI.md
   sudo chattr +i /home/viking-bot/.gemini/GEMINI.md
   ```

5. Prepare web and legal directories, install legal pages and configure Caddy:
   ```bash
   sudo install -d -m 0755 -o root -g root /srv/www/viking-games /srv/www/viking-games/legal/privacy /srv/www/viking-games/legal/support
   sudo install -m 0644 -o root -g root ops/legal/privacy/index.html /srv/www/viking-games/legal/privacy/index.html
   sudo install -m 0644 -o root -g root ops/legal/support/index.html /srv/www/viking-games/legal/support/index.html
   sudo install -d -m 0755 -o viking-bot -g viking-bot /srv/www/viking-games/web /srv/www/viking-games/web/preview /srv/www/viking-games/web/releases/init
   test -L /srv/www/viking-games/web/prod || sudo ln -sfn /srv/www/viking-games/web/releases/init /srv/www/viking-games/web/prod
   sudo chown -h viking-bot:viking-bot /srv/www/viking-games/web/prod
   ```
   Apply `ops/caddy/viking-games.caddy` into `/etc/caddy/Caddyfile`, run `sudo caddy validate --config /etc/caddy/Caddyfile` and reload Caddy.

6. Install and start the systemd units (the loop starts disarmed):
   ```bash
   sudo install -m 0644 -o root -g root ops/systemd/viking-feedback.service /etc/systemd/system/viking-feedback.service
   sudo install -m 0644 -o root -g root ops/systemd/viking-loop.service /etc/systemd/system/viking-loop.service
   sudo install -m 0644 -o root -g root ops/systemd/viking-loop.timer /etc/systemd/system/viking-loop.timer
   sudo systemctl daemon-reload
   sudo systemctl enable --now viking-feedback.service viking-loop.timer
   sudo systemctl restart viking-feedback.service
   ```
   Arm the loop only after v1 is verified healthy:
   ```bash
   sudo /usr/bin/python3 /opt/viking-ops/viking-loop.py --arm
   ```

## Tests

```bash
python3 -m py_compile ops/collector.py ops/viking-loop.py && PYTHONDONTWRITEBYTECODE=1 python3 -W default -m unittest discover -s ops/tests -v
```
