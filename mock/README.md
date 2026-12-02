# The mock

`dist-mock/ams-mock.html` is the whole frontend in one file. It opens from disk with no server and no network, and you are signed in as the administrator (Farhana Sultana, EMP-0445). It's the design handoff: every screen and every journey works.

It isn't a set of screenshots. It is the real app (the same routes and components as production), with the server code running inside the page against Postgres compiled to WebAssembly ([PGlite](https://pglite.dev)). The page starts from the bKash evaluation, already staged for the demo. Anything you do in it (raising a request, approving, building and publishing a form, posting a notice, exporting) runs the real server code, so it behaves as the live app does. Nothing leaves the page, and reloading resets it to the staged demo.

The **All screens** button (bottom left) lists every page, including the staged requests: a CapEx request waiting, one overdue and escalated, a campaign, exit clearances, a gift declaration, and a certificate.

## Build

```
npm run mock         # data, build, pack  ->  dist-mock/ams-mock.html (about 15 MB)
npm run mock:check   # opens it, visits every screen, runs the journeys
```

The staged dates are relative to the day of the build. Rebuild if the mock has sat for a while and everything reads as overdue.

## How it works

| File | What it does |
|---|---|
| `build-db.mjs` | Runs every migration in PGlite, stages the demo (`scripts/stage-demo.mjs`), and saves the data directory as `.out/pgdata.tgz` |
| `vite.config.mjs` | Builds `src/` as a single-page app. Server modules are swapped for the stand-ins in `shims/` |
| `shims/start.ts` | `createServerFn`: the handler runs in the page instead of over the network |
| `shims/pg.ts` | The `pg` driver over PGlite, one connection at a time (as the walks run the server) |
| `shims/session.ts` | The cookie session replaced by a held administrator session |
| `shims/crypto.ts`, `util.ts`, `empty.ts` | Node built-ins. Mail, LDAP, push and sockets fail as an unreachable server would |
| `server-routes.ts` | Downloads (`/records`, `/files`, `/exports`, `/topsheet`) and the webhook receiver, answered in the page |
| `main.tsx` | Loads the database, builds the admin session with the sign-in code, and starts the router on `#` URLs so the file works from disk |
| `pack.mjs` | Inlines the script, styles, engine and data into one HTML file |

Integrations that need the outside world (sending email, ServiceDesk, directory sync, SSO, push) don't connect. Their screens are there, and their actions fail the way an unreachable server's would. Email is recorded in the email log rather than sent.
