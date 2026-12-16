# PIMO Utility Reading

A NAS-hosted December pilot derived from LelaUtilities. The German staff portal imports VE-Zähler CSV exports, creates one reading round per property and generates a printable QR and link for each meter. Readers submit values or report an inaccessible meter without an account. Staff can track submissions, revoke or reissue open links, correct values with a recorded reason, and export a round as CSV.

This branch runs on Next.js and Node 24, using a local SQLite database. The legacy Supabase migrations describe the original cloud app and are outside the pilot deployment. Staff sign in with individual local accounts. Employees can create reading rounds, manage QR links and export results. Administrators also manage accounts, import meters and correct submitted readings. The administrator's Teamkonten page shows the latest recorded staff actions.

## Local development

Run Node 24. Install and start with `npm ci` and `npm run dev`. For a new database, provide `STAFF_PASSWORD` as a random one-time setup key of at least 20 characters. The default origin is `http://localhost:3200`. Set `DATABASE_PATH` to choose another data location.

## Deploy from a Mac

Use the Mac terminal to connect to the NAS with your existing SSH account. Confirm that Docker Compose works and check listener usage before choosing a public route.

```sh
ssh YOUR_NAS_USER@YOUR_NAS_HOST
docker compose version
docker ps --format '{{.Names}} {{.Ports}}'
```

Copy or check out this branch in a new project directory on the NAS. In that directory create a local environment file. This generates a password without putting its value in shell history.

```sh
umask 077
cp -n .env.example .env
if ! grep -Eq '^STAFF_PASSWORD=.{20,}$' .env; then
  utility_password=$(openssl rand -hex 24)
  printf 'APP_ORIGIN=http://localhost:13200\nUTILITY_LOCAL_PORT=13200\nSTAFF_PASSWORD=%s\n' "$utility_password" > .env
  unset utility_password
fi
docker compose up -d --build app
docker compose ps
```

For a private smoke test keep `APP_ORIGIN=http://localhost:13200`. Open a tunnel from your Mac with `ssh -N -L 13200:127.0.0.1:13200 YOUR_NAS_USER@YOUR_NAS_HOST` and visit `http://localhost:13200/login`. On the login page select **Erstes Administratorkonto einrichten**. Use the generated `STAFF_PASSWORD` from the NAS environment file as the setup key and choose a different personal password. For an existing pilot deployment, the previous shared password is the setup key. The setup page closes once the first admin is created and old shared-password sessions are ignored. Keep `STAFF_PASSWORD` only during initial setup. You can remove it from `.env` and recreate the app service once you have confirmed the new admin login.

Open **Teamkonten** as an administrator to add individual staff. Give each employee their username and temporary password privately. First login requires a new password. Disabling an account, resetting its password, or changing its role revokes that account's existing sessions. For ongoing access, keep a second administrator account under the control of a separate authorized staff member.

For reader access, set `APP_ORIGIN` to the final HTTPS URL before printing the QR sheets. If the NAS already has an HTTPS proxy, configure a route to the app through that proxy's reachable network and overwrite `X-Utility-Client` with the connecting client's address. Keep the underlying app port private. The included Caddy profile can provide HTTPS when ports 80 and 443 are available and public DNS and network routing point to this NAS. With that setup set `UTILITY_HOST` to the same hostname and run `docker compose --profile https up -d --build`. Check the health of the existing NAS services before enabling that profile.

## First reading round

1. Sign in, select the VE-Zähler CSV, and verify the imported counts. Re-imports update existing meter details and skip identical historical readings. A conflicting value for the same meter on the same day rolls back the import and identifies the record to review.
2. Select a property, title and due date. Links close after the due date in Europe/Berlin time.
3. Open the QR print view and use the browser to print or save a PDF. Share each code or its accompanying link with the intended recipient. A screenshot or PDF containing codes grants access to the relevant reading forms until submission, revocation or expiry.
4. Scan one QR from a phone on mobile data. Check the meter number, submit a reading, verify it in the dashboard and export CSV before distributing the rest. Use a test property or test database when validating the flow.

## Back up the database

Make a database snapshot using SQLite's online copy operation. Keep the output in a restricted location because it contains meter data and active link tokens.

```sh
umask 077
docker compose exec -T app node --input-type=module <<'JS'
import { DatabaseSync } from 'node:sqlite';
import { rmSync } from 'node:fs';
const path = '/tmp/utility-backup.sqlite';
rmSync(path, { force: true });
const database = new DatabaseSync(process.env.DATABASE_PATH);
database.prepare("VACUUM INTO ?").run(path);
database.close();
JS
docker compose cp app:/tmp/utility-backup.sqlite "./utility-backup-$(date +%Y%m%d-%H%M%S).sqlite"
docker compose exec -T app rm /tmp/utility-backup.sqlite
```

To rehearse recovery, start a separate local process with `DATABASE_PATH` pointing to a copy of the snapshot and verify meter and round counts. Keep backups out of Git. The pilot has manual entry and a German UI. Photo upload, OCR, offline capture, and automated reminders are outside this release.

## Reader assignments and delivery

As an administrator, open **Ablesekontakte** to create contacts and assign a default contact to a property. Open an individual meter from **Zählerbestand** to override its assignment. In a reading round, open **Versand vorbereiten**, select the meters to include, and choose **Versandauswahl speichern** to prepare the reading lists. Review the recipients, then select **Einladungen senden** to send one email with the deadline, list link, and a QR code embedded in the message body to each eligible contact. Once sending has started for a list, its meter selection is locked. Meters left unchecked can be prepared later in a separate list. The page shows which messages the mail server accepted. An email draft is also available.

For direct delivery, set `UTILITY_SMTP_USER` to the sender's full mailbox address and `UTILITY_SMTP_PASSWORD` to its password in the private NAS `.env`. The app uses SMTP on port 587 with required STARTTLS. `UTILITY_SMTP_HOST` defaults to Hetzner's `mail.your-server.de`. Recreate the app container after changing the settings. Test with an internal contact and test round before sending a live round.

An accepted message is excluded from subsequent sends for that list. A rejected message can be retried from the delivery page. If the connection or app was interrupted during sending and the outcome is uncertain, check whether the message arrived before sending another copy. To resume lists that were still waiting when the app stopped, select **Einladungen senden** again.

Generated lists keep their assignments. To reassign a meter that is already on a list, update the assignment, revoke the existing list, and generate lists again. Revocation also invalidates the previous individual QR URLs for meters on that list, so reprint affected labels.

Set `READING_ORIGIN` to an externally reachable HTTPS origin before sending links outside the network. The public proxy should route the reader pages (`/read/*` and `/reading-list/*`), `POST /api/submit`, and the required Next.js static assets, while staff workflows use `APP_ORIGIN`. Changing the environment value alone does not publish the app. Regenerate printed sheets after changing the reader origin.

## Meter details and reading history

Select a meter number from the inventory. Imported readings, round submissions, and correction or reopening records are available there. Administrators can edit meter details. Later imports match the original CSV identity and preserve manually edited fields while still adding dated readings. To correct a submitted value or reopen an active request, use the actions in the reading round.

## Remove test data

An administrator can remove individual reading rounds from the dashboard. Removed rounds are excluded from the dashboard, exports and reader access. Restore one under **Entfernte Runden** to recover the existing links and requests, subject to the original deadline. A removed round can also be deleted from **Datenverwaltung**.

Use **Datenverwaltung** to clear the meter inventory or just the imported historical readings. Individual meters, property inventory and contacts can be selected from their respective pages. Before deleting, review the affected records and type **LÖSCHEN**. The app verifies a full SQLite snapshot in `/data/backups/before-removal-…/database.sqlite` on the NAS data volume before committing the change. Copy an individual snapshot out of the volume when needed using `docker compose cp app:/data/backups/<backup-directory>/database.sqlite ./database.sqlite`. A full database restore also rolls back changes made after that snapshot.
