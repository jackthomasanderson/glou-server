# Deploying the Glou stack

**TL;DR**: Three commands. Docker pulls pre-built images, so nothing is compiled.

**Prerequisites**:
- Docker installed and running (includes Docker Compose v2).
- A recent browser to use the app: Safari and iOS Safari 16.4+, Chrome and Edge 111+, Firefox 128+ (or newer). iOS 15 and earlier are not supported.

**Action**:

1. Copy the environment file:
   ```bash
   cp .env.example .env
   ```

2. Open `.env` and set `JWT_SECRET`, `CONFIG_ENCRYPTION_KEY`, and `DB_PASSWORD` to real values (`.env.example` only ships insecure placeholders):
   ```bash
   openssl rand -base64 48   # JWT_SECRET
   openssl rand -hex 32      # CONFIG_ENCRYPTION_KEY
   openssl rand -base64 24   # DB_PASSWORD
   ```
   Paste each result as the corresponding value in `.env`.

   > [!CAUTION]
   > Do not skip this step. `docker compose up` refuses to start Postgres if `DB_PASSWORD` is empty or unset (there is no insecure fallback), and the API refuses to accept any request in production if `JWT_SECRET` or `CONFIG_ENCRYPTION_KEY` is unset, empty, still holds its exact `.env.example` placeholder value, is shorter than 32 characters (for `JWT_SECRET`: `openssl rand -base64 48` gives 64), or (for `CONFIG_ENCRYPTION_KEY`) is not 64 hexadecimal characters. It logs a `🛑 [startup] FATAL` message and exits. This check only applies when `NODE_ENV` is not `development`: local dev keeps working with a console warning.

3. Create the backups folder (Linux), then start the stack:
   ```bash
   mkdir -p backups && sudo chown 1001:1001 backups
   docker compose up -d
   ```
   The API runs as the unprivileged uid 1001 and writes its nightly backups to `./backups`. If the folder does not exist, Docker creates it owned by root and every backup fails with "Permission denied" (the API logs it at startup and **Administration → System Configuration → Data** shows a warning). Docker Desktop on macOS/Windows does not need this step.
   Docker pulls `glou-server-api` and `glou-server-web` from GHCR automatically. This starts the database, API and web only (~1.5 GB of RAM). For the optional label scan (~9 GB of disk, ~3 GB of RAM more), use `docker compose --profile scan up -d` instead.

4. Open [http://localhost:3000](http://localhost:3000), click **Sign up** (under the sign-in form), then **Create account**.
   The first account you create is automatically granted admin privileges. **Registration is then closed**: other people can only sign up once an admin turns on **Allow new accounts to register** in **Administration → System Configuration → Access**.

5. *(Optional)* Configure the instance from **Administration → System Configuration**.
   None of this is required to use the app: each section stays inactive until configured. Set up later, as needed:

   | Tab | Purpose |
   | :--- | :--- |
   | **Notifications** | One card per channel, each with its on/off switch, its settings and its test: **Email** (SMTP server for password resets and email notifications) and **Gotify** (URL and application token of a [Gotify](https://gotify.net/) server: every member's Gotify notifications go there, each titled with the member's name; members only choose in their profile whether to receive them). A channel switched off here stays unavailable in every member's preferences. |
   | **Access** | **Who can join**: whether new accounts may register. **Public URL**: the instance's canonical address and access mode (direct or behind a reverse proxy), with a check of that setting. |
   | **Data** | **Backups**: daily database backup (`pg_dump`) with retention and run time, a manual backup, and the history with download and restore. **Retention and cleanup**: how long expired audit logs, sessions/trusted devices and guest shares are kept. **Complete records from websites**: the **Vivino** and **Paste a link** sources, off by default, which add "Complete from…" buttons to the wines (see [Complete from Vivino or a link](./33-Complete-From-Vivino-Or-A-Link.md)). **Delete all data**: the purge of every bottle, cellar and log. |
   | **System** | The running version (to copy into a bug report), whether label scanning (the built-in Ollama service, `--profile scan`) is active, and the change history of this configuration. |

   > [!NOTE]
   > This panel is admin-only (`/admin`, access denied otherwise).

**Portainer, Synology Container Manager or another UI**:

The stack has no folder of its own on the host: the relative `./backups` in `docker-compose.yml` ends up in a folder Docker creates as root, where you cannot reach it. The API cannot write its backups there, and **an update that brings database migrations stops**: the API does not start, and the UI only says the `api` container is unhealthy. Before the first start:

1. In the stack, replace `- ./backups:/app/backups` with an absolute host path, e.g. `- /opt/glou/backups:/app/backups`.
2. On the host (SSH): `sudo mkdir -p /opt/glou/backups && sudo chown 1001:1001 /opt/glou/backups`.
3. Set `JWT_SECRET`, `CONFIG_ENCRYPTION_KEY` and `DB_PASSWORD` in the stack's environment variables (step 2 above), then deploy.

When the API does not start, its log gives the reason: in Portainer, **Containers → `<stack>-api-1` → Logs**; on the host, `docker logs <stack>-api-1`.

**Updating to a new version**:

Back up first (**Administration → System Configuration → Data → Back up now**): database migrations cannot be undone. On Linux, check that `backups` belongs to uid 1001 (`sudo chown 1001:1001 backups`), otherwise the backup fails. Then:
```bash
docker compose pull && docker compose up -d
```
To go back, see [Upgrade & Roll Back](./31-Upgrades-And-Rollback.md).

**Troubleshooting**:

| Error | Resolution |
| :--- | :--- |
| `port is already allocated` | Another process uses port 3000 (web). Stop the conflicting process, or change the port mapping in `docker-compose.yml`. (Postgres is not published to the host, see below, so port 5432 cannot conflict this way.) |
| `docker compose: command not found` | Your Docker installation uses the old CLI. Replace `docker compose` with `docker-compose` (hyphen). |
| API returns 401 on all requests | `JWT_SECRET` is empty or uses the placeholder. Set a real value in `.env` and restart: `docker compose up -d`. |
| `docker compose up` fails with `DB_PASSWORD is not set` | `DB_PASSWORD` is empty or missing in `.env`. Set a real password (`openssl rand -base64 24`) and retry. There is intentionally no insecure fallback. |
| API logs `🛑 [startup] FATAL ... still has its .env.example placeholder value` or `... is not set (or empty)` or `... is malformed` or `... is shorter than 32 characters`, then exits | `JWT_SECRET` or `CONFIG_ENCRYPTION_KEY` is missing or empty, matches the placeholder in `.env.example`, `JWT_SECRET` is shorter than 32 characters (generate a long one with `openssl rand -base64 48`; every member signs in again), or (`CONFIG_ENCRYPTION_KEY`) is not 64 hex characters. Generate real values (step 2 above) and restart. On a NAS UI (Synology Container Manager, Portainer...), make sure the variables are actually passed to the `api` container: an unset variable reaches it as an empty string. |
| Sign-in succeeds but you are logged out immediately (plain `http://` on a local network or NAS) | Session cookies are only marked `Secure` when `APP_URL` starts with `https://`. Set `APP_URL` in `.env` to the address you actually use (e.g. `http://192.168.1.20:3000`) and restart. If TLS is terminated by a proxy while `APP_URL` says `http`, set `COOKIE_SECURE=true`. Over plain HTTP, offline mode, app installation and the clipboard are limited by the browser; use HTTPS to remove these limits. |
| Every member gets `Too many requests` at sign-in at the same time, or the session list shows the same address for everyone | The address each request is counted on depends on how many reverse proxies sit in front of the `web` container. Set `TRUSTED_PROXY_HOPS` in `.env`: `1` (default) behind one reverse proxy that appends the client address to `X-Forwarded-For`, `0` when `web` is reached directly. Then `docker compose up -d`. See [Client address and reverse proxy](./16-Network-Public-URL-Configuration.md#client-address-and-reverse-proxy). |
| `permission denied` on `/app/backups` or `/app/uploads`, or the API restarts in a loop, after replacing a named volume with a host folder | The API container always runs as user `1001:1001` (`PUID`/`PGID` from the linuxserver.io convention are **not** supported). Give that user the folder: `sudo chown -R 1001:1001 <folder>`. On Synology, do it from SSH, or set the folder's permissions for a user with UID 1001. |
| Portainer (or another UI) says `dependency failed to start: container …-api-1 is unhealthy` | The API did not start. Read its log (see **Portainer, Synology Container Manager or another UI** above). After an update, the most common cause is `[backup] Migrations are pending, but /app/backups is not writable`: use an absolute `backups` path owned by uid 1001, as described above, then redeploy. |
| `image not found` / pull error | The GHCR packages may be private. Authenticate first: `docker login ghcr.io -u YOUR_GITHUB_USERNAME`. |
| Prisma migration error on startup | The `db` container was not ready. Run `docker compose restart api` to retry the migration. |
| Sign-up or sign-in fails with "unexpected error" (or "this address is not allowed") when you open Glou by IP, e.g. `http://192.168.1.20:3000`, and nothing shows in the logs of `api` or `web` | The API refuses state-changing requests from an unknown address. Set `APP_URL` in `.env` to the exact address you type in the browser (e.g. `http://192.168.1.20:3000`), then recreate the `api` container. Several addresses: list them in `CSRF_TRUSTED_ORIGINS`, comma-separated. The `api` log then shows a `[csrf] Rejected ...` line when this happens. |
| "New account registration is currently closed on this instance", or no **Sign up** link on the login page | Expected after the first account exists. An admin opens registration in **Administration → System Configuration → Access → Allow new accounts to register** and can turn it off again once the person has signed up. |
| Need a one-off `psql` shell on the database | Postgres is intentionally not exposed to the LAN/host (`expose`, not `ports`, in `docker-compose.yml`). Use `docker compose exec db psql -U glou -d glou_db` instead of opening the port. |
