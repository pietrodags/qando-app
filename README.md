# qando

qando helps a group find a date that works for everyone. The organizer proposes dates and times and shares a link; participants vote without creating an account; the organizer reads the results and confirms the date.

Live at [qando.app](https://qando.app). Planning and design documents are in [`docs/`](docs/README.md); the work is tracked on the [GitHub Project](https://github.com/users/pietrodags/projects/1).

### Preview

Click a screen to see it full size.

<table width="100%">
  <tr>
    <th width="50%">Create: what are we organizing?</th>
    <th width="50%">Create: which days</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/preview-01.jpg"><img src="docs/screenshots/preview-01.jpg" width="100%" alt="Create: what are we organizing?, on a laptop and on a phone" /></a></td>
    <td><a href="docs/screenshots/preview-02.jpg"><img src="docs/screenshots/preview-02.jpg" width="100%" alt="Create: which days, on a laptop and on a phone" /></a></td>
  </tr>
  <tr>
    <th width="50%">Results</th>
    <th width="50%">Connected apps</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/preview-03.jpg"><img src="docs/screenshots/preview-03.jpg" width="100%" alt="Results, on a laptop and on a phone" /></a></td>
    <td><a href="docs/screenshots/preview-04.jpg"><img src="docs/screenshots/preview-04.jpg" width="100%" alt="Connected apps, on a laptop and on a phone" /></a></td>
  </tr>
</table>

<details>
<summary>More screens (10)</summary>
<br>

<table width="100%">
  <tr>
    <th width="50%">Create: which times</th>
    <th width="50%">Create: review the options</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/preview-05.jpg"><img src="docs/screenshots/preview-05.jpg" width="100%" alt="Create: which times, on a laptop and on a phone" /></a></td>
    <td><a href="docs/screenshots/preview-06.jpg"><img src="docs/screenshots/preview-06.jpg" width="100%" alt="Create: review the options, on a laptop and on a phone" /></a></td>
  </tr>
  <tr>
    <th width="50%">Create: deadline, name and email</th>
    <th width="50%">Sign-in code</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/preview-07.jpg"><img src="docs/screenshots/preview-07.jpg" width="100%" alt="Create: deadline, name and email, on a laptop and on a phone" /></a></td>
    <td><a href="docs/screenshots/preview-08.jpg"><img src="docs/screenshots/preview-08.jpg" width="100%" alt="Sign-in code, on a laptop and on a phone" /></a></td>
  </tr>
  <tr>
    <th width="50%">My events</th>
    <th width="50%">Manage an open event</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/preview-09.jpg"><img src="docs/screenshots/preview-09.jpg" width="100%" alt="My events, on a laptop and on a phone" /></a></td>
    <td><a href="docs/screenshots/preview-10.jpg"><img src="docs/screenshots/preview-10.jpg" width="100%" alt="Manage an open event, on a laptop and on a phone" /></a></td>
  </tr>
  <tr>
    <th width="50%">Voting closed</th>
    <th width="50%">Manage: date confirmed</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/preview-11.jpg"><img src="docs/screenshots/preview-11.jpg" width="100%" alt="Voting closed, on a laptop and on a phone" /></a></td>
    <td><a href="docs/screenshots/preview-12.jpg"><img src="docs/screenshots/preview-12.jpg" width="100%" alt="Manage: date confirmed, on a laptop and on a phone" /></a></td>
  </tr>
  <tr>
    <th width="50%">Date confirmed, as participants see it</th>
    <th width="50%">Event cancelled</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/preview-13.jpg"><img src="docs/screenshots/preview-13.jpg" width="100%" alt="Date confirmed, as participants see it, on a laptop and on a phone" /></a></td>
    <td><a href="docs/screenshots/preview-14.jpg"><img src="docs/screenshots/preview-14.jpg" width="100%" alt="Event cancelled, on a laptop and on a phone" /></a></td>
  </tr>
</table>

</details>

## Run it locally

Requires Node.js 26 (see `.nvmrc`; 24.15+ also works) and npm 11.

```sh
npm ci          # install every workspace
npm run build   # build domain, contracts, date-reader, api and web
npm test        # run the unit tests of every workspace
npm run mutation  # mutation testing of every workspace (StrykerJS)
npm run e2e     # acceptance tests: the Gherkin features in a browser (see below)
npm run check   # format check, lint, type-check, the code guide, references, comments and palette checks (run before every pull request)
npm run check:guide # only the code guide check: docs/code-guide.md against the code
npm run check:references # only the references check: no file points to a document outside this repository
npm run check:comments # only the comments check: every name in backticks exists, no history, no line past 100 columns
npm run check:palette  # only the palette check: no stylesheet but _tokens.scss reads a palette colour
npm run lint:fix    # apply ESLint autofixes
npm run format      # format with Prettier (Markdown and Gherkin are left as written)
npm run start:api   # API on http://localhost:3000 (PORT to change it)
npm run start:web   # web app on http://localhost:4200 (proxies /api to the API)
```

The API reads `DATABASE_URL` (a PostgreSQL connection string); without it, `GET /api/health` reports the database as down. It does not start without `BETTER_AUTH_SECRET` (signs the session cookies, at least 32 random characters) and `BETTER_AUTH_URL` (the public address of the pages, which sessions are trusted from); `start:api` and `npm run e2e` set local values for both (`http://localhost:4200`, the web dev server that forwards `/api`), and Render generates the secret. The voters' emails are recognized with a key derived from the secret: change it, and in an event that asks for the email one that voted can vote again while voting is open. The links of the people on an event's list of who votes are made with another: change the secret, and the ones sent stop working. `db:delete-participant` then knows neither those emails nor those links: keep the secret of before, with which it does. Sign-in codes go out through the SMTP server of `SMTP_HOST`, `SMTP_PORT` (587 by default), `SMTP_SECURE` (TLS required unless `false`, for a local SMTP sink without a certificate), `SMTP_USER` and `SMTP_PASSWORD` (both or neither) and `MAIL_FROM` (the sender, `qando <no-reply@qando.app>` by default); without `SMTP_HOST` the API warns at start and every code fails to be delivered (`502`). `render.yaml` sets the host, port and sender; the user and password are set by hand in Render. Signing in with Google needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, the OAuth client registered in Google Cloud with `<BETTER_AUTH_URL>/api/auth/callback/google` as its redirect address; without them the API warns at start and nobody can sign in that way.

### API contract

Every endpoint is defined once in `packages/contracts` with its Zod schemas: the API serves them, the web uses their types, and the OpenAPI document is generated from them. Browse it with Swagger UI at `/api/docs` (`http://localhost:3000/api/docs`, or `https://qando.app/api/docs`); the raw document is at `/api/openapi.json`. A test fails if the API does not serve an endpoint of the contract or answers it outside its schemas.

Workspace packages export their TypeScript sources under the `@qando/source` condition, so type-checking, tests and `start:api` use the packages without building them first; builds and production use the compiled `dist`.

### Acceptance tests

The stories' Gherkin features in `e2e/features` run in Chromium with [playwright-bdd](https://vitalets.github.io/playwright-bdd/); step definitions live in `e2e/steps`. A feature runs once its story is being built (the list in `e2e/playwright.config.ts`); `smoke.feature` checks that the web, the API and the database work together.

```sh
npx playwright install chromium               # once per computer (in e2e/)
DATABASE_URL=postgres://... npm run e2e       # starts the API and the web, then runs the features
E2E_BASE_URL=https://qando.app npm run e2e    # runs them against a deployed version, starts nothing
npm run e2e -- --project phone                # Playwright's own options: here, one screen's features
```

Locally and in CI the run first applies the migrations to `DATABASE_URL`, and the steps store each scenario's events straight in it (`@qando/api/seed`, the same code as `db:seed`); against a deployed URL only `smoke.feature` runs and nothing is stored. The run also starts a mailbox (`e2e/mailbox`, ports 2525 and 2526): the API sends its emails there over SMTP, the steps read the sign-in codes from it, and no email leaves the computer. A server already running on port 3000 or 4200 is never reused: the run stops, and that server has to be stopped first. The web is built once for the run, so code edited while it runs changes nothing in it. Every feature runs on three screens (the `phone`, `tablet` and `desktop` projects), and so do the layout checks (`layout phone`…). CI runs them on every pull request against a PostgreSQL service, each screen's features in two jobs and its layout checks in another, all at once, and attaches the HTML report of a job when it fails.

### Mutation testing

StrykerJS mutates the code of each workspace and runs its unit tests against every mutant. A run fails below the threshold of its workspace: **85 %** for `packages/domain` and `packages/date-reader`, **70 %** for the rest (`stryker.config.mjs` in each workspace, shared settings in `stryker.base.mjs`). Runs are incremental: only changed code and its tests are mutated again, the rest is reused from `reports/stryker-incremental.json`. The HTML report is written to `reports/mutation/mutation.html`; in CI each workspace is a job of its own and its report is attached to the run. The web's, the API's and the date reader's are split in parallel parts, each held to the threshold on its own and with its own incremental report (`reports/stryker-incremental-part-rest.json`): `STRYKER_PART=rest npm run mutation` in `apps/web` or `apps/api` runs one part locally (their `stryker.parts.mjs` names them), and `STRYKER_PART=2` in `packages/date-reader`, whose five are numbered; without it every file is mutated. Files can be moved between the web's parts, or the API's, and only theirs are mutated again.

Not mutated: process entry points (`main.ts`, `migrate.ts`, `seed.ts`) and the code covered only by integration tests (`apps/api/src/db/migrate.ts`, `schema.ts`, the repositories, `src/seed/seed-event.ts` and `src/seed/index.ts`). StrykerJS cannot drive `ng test` yet, so in `apps/web` it builds the specs with `ng test --dump-virtual-files` (with `vitest-stryker-build.config.mts`, which runs none of them) and runs the compiled files with `vitest-stryker.config.mts`, which mirrors the settings of the Angular CLI (with `vitest-stryker-without-landing.config.mts` in a part that mutates nothing of the landing, whose tests play the wizard's own steps whole).

### Database

The schema lives in `apps/api/src/db/schema.ts` (Drizzle); every change becomes a versioned SQL migration in `apps/api/drizzle/`, reviewed in the pull request.

```sh
npm run db:generate --workspace @qando/api   # write the migration for the schema changes
npm run db:migrate --workspace @qando/api    # apply pending migrations to DATABASE_URL
npm run db:seed --workspace @qando/api       # add the demo events to DATABASE_URL and print their links
npm run db:delete-participant --workspace @qando/api -- <link> [name] [--email=<address>] [--yes]   # delete one vote on request
npm run test:integration                     # integration tests against a PostgreSQL server
```

`db:seed` adds five demo events dated from the day it runs, one per state the pages show (open, open and anonymous, closed pending confirmation, confirmed, cancelled), with votes, and prints the links that open them (vote, results, manage, each vote's edit link) built on `QANDO_WEB_URL` (`http://localhost:4200` by default; `https://qando.app` with the production database). Each run adds new events and never changes earlier ones.

`db:delete-participant` deletes one participant's vote from one event in `DATABASE_URL`, for a request sent to `privacidad@qando.app`: the voter's edit link (`…/vote/<id>/my-vote#t=<token>`) names their vote, and whoever is on the event's list of who votes, voted or not; without it, the event's link (`…/vote/<id>`) and the voter's name name the event's one voter with that name (none when several have it, nor on an event that is anonymous or asks its voters for an email); in one that asks for it, `--email=<address>` names the vote of that email. It needs the `BETTER_AUTH_SECRET` the API runs with. In any event, `--email` with the email of its organizer's account names the organizer's own vote, which a name never does (one they cast signed out is any voter's, unless the event asks for the email). Without `--yes` it only says which vote it found and, when votes or names have been deleted there on request before and this one may not be what is asked for now, since when, for the voter to be asked first (it says so too when it finds nothing there); run it again with `--yes` to delete it and its answers, with the voter's name on the event's list and on the saved list it came from. Against production, `DATABASE_URL` is the database's external URL in Render, with `PGSSLMODE=require` (that URL needs TLS).

Integration tests need `TEST_DATABASE_URL`, a PostgreSQL 18 server where they may create and drop databases (e.g. `postgres://postgres:postgres@localhost:5432/postgres`); each test file gets its own empty database. CI runs them against a PostgreSQL service.

| Workspace | Path | What |
|---|---|---|
| `@qando/domain` | `packages/domain` | Pure domain logic, no framework or database |
| `@qando/contracts` | `packages/contracts` | Schemas and types shared by API and web |
| `@qando/date-reader` | `packages/date-reader` | Reads a phrase that says when an event could take place (Spanish, Catalan, English) into date and time options |
| `@qando/api` | `apps/api` | Express API (TypeScript) |
| `@qando/web` | `apps/web` | Angular 22 web app (zoneless, Vitest) |
| `@qando/e2e` | `e2e` | Acceptance tests: Gherkin features (one per user story) run with playwright-bdd |
| — | `docs` | Stories, sitemap, diagrams, API contract, mockups, backlog |

## Deployment

[`render.yaml`](render.yaml) describes the production stack on Render, in Frankfurt: the web at `https://qando.app` as a static site on Render's CDN (it forwards `/api/*` to the API, so both share one public URL), the API as a Node web service and a managed PostgreSQL database. Every push to `main` deploys once the CI checks pass; pending migrations are applied before the new API version starts, and a failed migration stops the deploy. The secrets are set by hand in Render, never in the repository: the SMTP user and password that sign-in codes are sent with, and `GEMINI_API_KEY`, the key of Google's Gemini API (paid tier) that date phrases are copy-edited with before they are read; without that key the API still starts and reads every phrase as written. So are `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, for signing in with Google.

## Copyright

Copyright © 2026 Pietro D'Agostino. All rights reserved. The source is public for reference only: no licence is granted to use, copy, modify or distribute it ([`LICENSE`](LICENSE)).
