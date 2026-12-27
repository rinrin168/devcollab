# DevCollab

A shared board for small dev teams: workspaces, invites, projects, tasks, comments, history and roles.

## Start it

Double-click `Start DevCollab.cmd`, or run `npm start` and open http://localhost:4321. Keep the window open while you use it. It needs Node.js 24 or newer and nothing else.

Opening `index.html` directly shows the landing page, but sign-up works only through the address above.

## Share it for testing

Double-click `Share DevCollab.cmd`. It gives DevCollab a public web address through ngrok, opens it, and stops sharing when you close the window. Your data stays on this computer.

Before the first time:

1. Make a free account at https://ngrok.com.
2. If ngrok is not installed, run `winget install ngrok -s msstore`.
3. Copy your authtoken from the ngrok dashboard and run `ngrok config add-authtoken YOUR_TOKEN`. Treat it like a password.

While sharing:

- Close the normal DevCollab window first. Only one can run at a time, and both use the same data.
- Use the public address yourself too, and log in again there. Invite links copied from it work for everyone.
- Visitors see a notice from ngrok first and click through it.
- Anyone who has the address can create an account. Nobody sees your workspace without an invite.
- This computer must stay on.

## Email

Invites and password resets are emailed once you connect an SMTP account. Copy `.env.example` to `.env`, fill in `SMTP_URL` and `MAIL_FROM`, and start DevCollab again. Treat `.env` like a password: it is never committed or served.

Without email, invites are links you copy, and you can make a reset link by hand on this computer:

    npm run reset-link -- person@example.com

If you are sharing through ngrok, add your public address to the end of that command.

## Link GitHub

Owners and admins connect a repository under a project's Settings. DevCollab gives you an address and a secret to add as a webhook in the repository's own settings. It needs an address GitHub can reach, so do this while sharing or hosted, not on localhost.

After that, a ticket number like `DC-142` links code to its task when it appears in a branch name, a commit message or a pull request title. When a task's last open pull request is merged, the task moves to Done. You can switch that off. Only new activity is linked, and guests never see any of it.

## Host it

DevCollab runs on any host with Node.js 24 or newer and a disk that is kept between restarts. A free plan without a kept disk loses every account and task when it restarts.

1. Start command: `npm start`. There is nothing to install or build.
2. Set `PUBLIC_URL`, `HOST=0.0.0.0`, `DB_FILE` (a path on the kept disk) and `TRUST_PROXY`, as shown in `.env.example`. Hosts usually set `PORT` themselves.
3. Set `SMTP_URL` and `MAIL_FROM`. Some hosts block SMTP on their free plans.
4. Use `/healthz` as the health check.
5. Run one copy only, and turn on the host's disk backups.

## Where things are

- `index.html`, `assets/`: the landing page
- `app/`: the app's screens (`app.js` pages, `board.js` board and task panel, `lib.js` helpers, `app.css` styles)
- `server/`: `server.js` web server, `share.js` sharing through ngrok, `api.js` every action, `permissions.js` who may do what, `auth.js` passwords, sessions and reset links, `mail.js` email, `github.js` GitHub linking, `settings.js` settings, `reset-link.js` reset links by hand, `db.js` tables
- `data/`: your database, made on first start. Back up this folder while DevCollab is stopped. Never share or publish it.
- `design.md`: the design rules
- `test/`: run with `npm test`

## Who can do what

| | Owner | Admin | Project lead | Member | Guest |
|---|---|---|---|---|---|
| Rename or delete the workspace | yes | | | | |
| Invite people, change roles | yes | yes, except admins | | | |
| Rename or delete projects | yes | yes | | | |
| Create projects, share them | yes | yes | yes | | |
| Open projects | all | all | all | shared with them | shared with them |
| Create and edit tasks | yes | yes | yes | yes | |
| Delete tasks | any | any | any | their own | |
| Comment | yes | yes | yes | yes | if allowed |

## Settings

Set these as environment variables or in `.env`.

- `PORT`: 4321 unless set.
- `HOST`: 127.0.0.1 unless set, which means this computer only.
- `DB_FILE`: `data/devcollab.db` unless set.
- `PUBLIC_URL`: the https address once hosted. It turns on secure cookies, and only that address is accepted.
- `TRUST_PROXY`: how many proxies the host puts in front of the app. Attempt limits need this to tell visitors apart. Leave it out when nothing is in front.
- `SMTP_URL`, `MAIL_FROM`: email.

## Not built yet

Changing the email on an account, handing a workspace to a new owner, notifications, Markdown, labels, checklists, attachments, custom columns, search.
