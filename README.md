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

## Where things are

- `index.html`, `assets/`: the landing page
- `app/`: the app's screens (`app.js` pages, `board.js` board and task panel, `lib.js` helpers, `app.css` styles)
- `server/`: `server.js` web server, `share.js` sharing through ngrok, `api.js` every action, `permissions.js` who may do what, `auth.js` passwords and sessions, `db.js` tables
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

Environment variables: `PORT` (4321), `HOST` (127.0.0.1, this computer only), `DB_FILE`, and `PUBLIC_URL` (the https address once hosted; it turns on secure cookies and accepts only that address).

## Not built yet

Email sending (invites are links you copy, and there is no password reset), GitHub linking, notifications, Markdown, labels, checklists, attachments, custom columns, search.
