# qando — Diagrams

Four diagrams, each answering one question. They are written in Mermaid, so GitHub renders them and they change with the code.

1. [Architecture](#1-architecture): which parts run where, and how they talk.
2. [Entity-relationship](#2-entity-relationship): what is stored, with keys, relations and constraints.
3. [Main flow](#3-main-flow): create → share → vote → results → confirm, with the relevant errors.
4. [Email flow](#4-email-flow): how an email goes from a trigger to the inbox, and what happens when it fails.

## 1. Architecture

```mermaid
flowchart LR
  subgraph Browser
    spa["Angular SPA<br/>(Transloco es.json)"]
  end
  cdn["CDN<br/>(static files)"]
  subgraph EU["EU managed hosting"]
    api["API — Node.js + Express + TypeScript<br/>routes · Zod validation · permissions<br/>domain (options, votes, results)<br/>date rules reader<br/>Better Auth (email code, sessions)"]
    worker["Email outbox<br/>(inside the API's process)"]
    db[("PostgreSQL<br/>Drizzle ORM + migrations")]
  end
  smtp["Transactional email provider<br/>(SMTP, EU)"]
  ai["Text editor (LLM)<br/>Gemini API"]
  chat["Chat apps<br/>(WhatsApp, Telegram…)"]

  spa -->|"loads app"| cdn
  spa -->|"JSON over HTTPS<br/>session cookie · capability token header"| api
  api -->|SQL| db
  worker -->|"reads pending rows<br/>FOR UPDATE SKIP LOCKED"| db
  worker -->|"Nodemailer SMTP"| smtp
  api -->|"sign-in and voter's codes, sent at once"| smtp
  api -->|"phrase to copy-edit"| ai
  chat -->|"link preview (og: tags)"| api
```

| Part | Responsibility | Notes |
|---|---|---|
| Angular SPA | Views, routing, guards, forms; typed API client generated from the contract | Served as static files by the CDN. Never holds secrets. |
| API | Every validation and permission check; domain logic; sessions; capability tokens | One Express app. Zod schemas in a shared `contracts` package are the single source for validation, types and the OpenAPI document (Swagger UI). |
| Email outbox | Sends the queued emails (summary, voting closed), retries with growing waits | Runs inside the API's process, 30 seconds after each run has ended, never inside a request, so a slow SMTP server never delays an answer. Restarts resume the queue; row locks keep two processes (during a deploy) from sending the same email. |
| PostgreSQL | Users, sessions, events, options, votes, confirmations, the email queue | Every compound operation runs in one transaction. |
| Email provider | Delivers email over SMTP | Scaleway Transactional Email (EU), STARTTLS on port 587; a test SMTP server in the tests. |
| Text editor (LLM) | Copy-edits the organizer's phrase into a well-written one in the same language; never returns dates | Google's Gemini API (paid tier), called only by the API behind its own interface, with a 3 s limit and a check of its answer; any failure falls back to the phrase as written. The API's rules reader turns the phrase into options, validated with the same rules as manual dates. |

The hosting provider is chosen by comparing costs; the decisions and the deployment configuration are in the technical decisions document.

## 2. Entity-relationship

```mermaid
erDiagram
  USER ||--o{ SESSION : "has"
  USER ||--o{ EVENT : "owns"
  USER |o--o{ CANCELLED_EVENT : "cancelled"
  USER ||--o{ VOTER_LIST : "keeps"
  VOTER_LIST ||--|{ VOTER_LIST_PERSON : "names (1..300)"
  EVENT ||--|{ OPTION : "offers (1..60)"
  EVENT ||--o{ PARTICIPATION : "receives"
  EVENT ||--o{ EVENT_VOTER : "lets vote (named only)"
  EVENT_VOTER |o--o| PARTICIPATION : "casts"
  PARTICIPATION ||--|{ VOTE : "answers"
  OPTION ||--o{ VOTE : "is answered by"
  EVENT ||--o| CONFIRMATION : "may have"
  OPTION ||--o| CONFIRMATION : "is confirmed as"
  EVENT ||--o{ NOTIFICATION : "queues (≤ 1 per type)"
  EVENT ||--o{ EMAIL_PROOF : "keeps (verified only)"

  USER {
    text id PK
    text name
    text email UK "lowercase"
    bool email_verified "true: set by the code"
    timestamptz created_at
    timestamptz last_seen_at "a session created or renewed"
  }
  SESSION {
    text id PK
    text user_id FK
    text token UK "signed in the cookie"
    timestamptz expires_at
  }
  VERIFICATION {
    text id PK
    text identifier "sign-in-otp-email, or email-verification-otp-fingerprint"
    text value "code hash and attempts"
    timestamptz expires_at
  }
  EVENT {
    uuid id PK
    text public_id UK "participation link"
    text results_id UK "results link"
    text management_token_hash UK
    text idempotency_key "nullable, of the send that stored it"
    text owner_id FK
    text organizer_email
    text title "1..50 chars"
    text note "nullable, ≤ 150"
    text time_zone "IANA"
    date deadline
    timestamptz closes_at "deadline 23:59 in time_zone"
    enum voter_identity "anonymous | named | verified"
    text voter_list_name "nullable: whoever has the link votes"
    uuid voter_list_id "nullable, no key"
    timestamptz deletions_on_request_since "nullable: none since it is kept"
    enum state "open | closed | confirmed"
    timestamptz created_at
  }
  OPTION {
    uuid id PK
    uuid event_id FK
    int position "chronological"
    date start_date
    date end_date "nullable: single date"
    time start_time "nullable: whole day"
    time end_time "nullable: single time"
  }
  PARTICIPATION {
    uuid id PK
    uuid event_id FK
    text name "nullable: anonymous"
    text edit_token_hash UK "nullable: cast by the organizer or an EVENT_VOTER"
    uuid voter_id FK, UK "nullable: of nobody on a list"
    boolean by_organizer "one at most per event"
    text email_fingerprint "nullable: verified events only"
    timestamptz created_at
    timestamptz updated_at
  }
  EVENT_VOTER {
    uuid id PK "their link's token comes from it"
    uuid event_id FK
    text name
    boolean link_sent "the organizer has sent it"
  }
  EMAIL_PROOF {
    text token_hash PK "of the vote-edit token"
    uuid event_id FK
    text email_fingerprint
    timestamptz created_at
  }
  VOTE {
    uuid participation_id PK, FK
    uuid option_id PK, FK
    uuid event_id FK "same event on both sides"
    enum state "available | preferred | unavailable"
  }
  CONFIRMATION {
    uuid event_id PK, FK
    uuid option_id FK
    timestamptz confirmed_at
  }
  NOTIFICATION {
    uuid id PK
    uuid event_id FK
    enum type "summary | voting_closed"
    text recipient
    timestamptz scheduled_at
    enum status "pending | sent | failed"
    int attempts
    text last_error "no credentials or personal data"
    timestamptz sent_at
    uuid message_id "new each time the row is queued again"
  }
  CANCELLED_EVENT {
    text public_id PK
    text results_id UK
    text title
    timestamptz cancelled_at
    text owner_id "no key; none before owners were kept"
  }
  VOTER_LIST {
    uuid id PK "made by the page"
    text owner_id FK
    text name
    timestamptz created_at
  }
  VOTER_LIST_PERSON {
    uuid id PK
    uuid list_id FK
    text name
  }
```

`VERIFICATION` (sign-in codes and voters' codes) has no relation: a sign-in code belongs to an email that may have no account yet, a voter's code to an email in one event, named by its fingerprint. `CANCELLED_EVENT` (tombstones) has none to the event it replaces, which it outlives; it names the account that owned the event without a foreign key, so cancelling never waits for an account being deleted, and whatever deletes an account deletes its tombstones by owner, or gives them to the account it is joined to. The ones cancelled before owners were kept have none.

`EMAIL_PROOF` says which email a vote-edit token has confirmed in an event; it has no key to `PARTICIPATION`, as an email is confirmed before it votes, by as many tokens as devices it is used from, and each of them reads and edits the one vote with that `email_fingerprint`. The fingerprint is a keyed hash of the event and the email, the same for the ways of writing one mailbox (`eva+cena@…`); the voter's email itself is not stored.

`EVENT_VOTER` is a person on the event's list of who votes. The token of their own link is worked out from their `id` with a key derived from the server's secret, and neither it nor its hash is stored. The list is the event's own, copied from the `VOTER_LIST` of `voter_list_id`, to which it has no key: that one changes apart and may be deleted.

**Constraints**

| Table | Constraint | Why |
|---|---|---|
| EVENT | `public_id`, `results_id`: ≥ 128 random bits, unique | Capability links that cannot be guessed. They are kept in clear because the management page shows them again; the management token is only stored as a hash. |
| EVENT | `owner_id` NOT NULL | Every event belongs to a verified account. Added with sign-up (HU01), in the same migration as the `USER` table: the events stored before it (by the seed script) got the verified account of their organizer email, and the seed script creates that account from then on. |
| EVENT | `voter_identity` NOT NULL | Every event says what it asks of its voters. |
| EVENT | `voter_list_name` only when `voter_identity` is `named`, and with `voter_list_id` or neither | What says that the event has a list is its name, not its people: with nobody left on it, nobody votes. |
| EVENT | `deletions_on_request_since`: the first deletion's instant, and no other's | Nothing says whose vote or name was deleted. With the first one, a vote cast before it and found by its own link is known to be the one that link has always held, unless the event asks for the email: a link finds there the vote of the email it has confirmed. |
| EVENT_VOTER | `ON DELETE CASCADE` from `EVENT` | The list goes with the event. Its names have no unique key, as in VOTER_LIST_PERSON. |
| USER | `email` unique | One account per email; Better Auth stores it lowercase. |
| SESSION | `token` unique, `ON DELETE CASCADE` from `USER` | The cookie carries the token signed with the server's secret, so the stored token alone does not open a session. |
| OPTION | `end_date > start_date` when set; `end_time > start_time` when set; times only when `end_date` is null; unique (`event_id`, `start_date`, `end_date`, `start_time`, `end_time`) with nulls not distinct; unique (`event_id`, `position`) | No degenerate ranges, times only on single dates, no exact duplicates (a whole day twice counts as a duplicate), one option per position. |
| OPTION | At most 60 per event, dates at most 12 months ahead | Checked by the API in the same transaction (a row count is not a column constraint). |
| PARTICIPATION | Unique (`event_id`, `email_fingerprint`) | An email votes once in an event, also when two devices vote at once. The votes without one (null) are not limited. |
| PARTICIPATION | `voter_id` unique; composite FK (`voter_id`, `event_id`) to `EVENT_VOTER`, `ON DELETE NO ACTION` | A person on the list votes once, also from two devices at once, and never in another event. Whoever has voted cannot be deleted before their vote, and deleting the event removes both. |
| PARTICIPATION | `edit_token_hash`, `voter_id` or `by_organizer` set | No vote is stored that nobody could open again. |
| EMAIL_PROOF | Primary key `token_hash`; index (`event_id`, `email_fingerprint`) | A token confirms one email, in one event; an email may be confirmed by several tokens. |
| VOTER_LIST | No new one in an account with 50; `ON DELETE CASCADE` from `USER` | Counted by the API with the account's row held, as a row count is not a column constraint. Two accounts joined into one may keep more. The lists go with the account. |
| VOTER_LIST_PERSON | Nobody twice in a list; `ON DELETE CASCADE` from `VOTER_LIST` | Checked by the API, which takes as one person a name written in another case or with other spaces. Not a unique key: a name of 30 characters as people see them can be too long for an index. |
| VOTE | Composite FKs (`participation_id`, `event_id`) and (`option_id`, `event_id`) | A vote can never point at an option of another event. |
| VOTE | Partial unique index: one `preferred` per participation | At most one preferred option. |
| — | Text lengths (title, note, names) | Not a column check: lengths count characters as people see them (graphemes), which only the domain does; the API validates them before writing. |
| CONFIRMATION | Primary key `event_id` | A confirmation is final: a second one is impossible. |
| NOTIFICATION | Unique (`event_id`, `type`) | One summary row and one "voting closed" row per event (the latter reused at each closing): retries and restarts never create duplicates. |

**Deletion policy (cancelling an event).** One transaction inserts the `CANCELLED_EVENT` row and deletes the `EVENT`. Options, participations, votes, the people on its list, the proofs of its voters' emails, the confirmation and its notifications go with it (`ON DELETE CASCADE`).

**Deletion policy (deleting an account).** An organizer deletes their account with a code sent to its email. One transaction holds the `USER` row, deletes its events (everything under them cascades), its tombstones (by owner) and then the `USER`, whose sessions and lists of who votes cascade, and uses the code up. `EVENT.owner_id` stays `ON DELETE RESTRICT`, so an account is never deleted with events left behind.

**Correspondence with the storage.** Each entity is one PostgreSQL table, defined in Drizzle and created by versioned migrations. `USER`, `SESSION` and `VERIFICATION` are Better Auth's tables through its Drizzle adapter: their exact columns follow the library, and only the fields that matter here are shown. So is `accounts`, not shown: one row per Google account that signs in to a `USER`, with its identifier at Google and none of its tokens.

## 3. Main flow

```mermaid
flowchart TD
  A([Organizer opens qando]) --> B[Wizard: title, name, dates, times, deadline, email]
  B --> C{Signed in?}
  C -->|no| D[Code sent to the email]
  D --> E{Code right?}
  E -->|wrong / expired| D
  E -->|yes| F[Account + event + session in one transaction]
  C -->|yes| F
  F --> G[¡Hecho! participation link + summary email queued]
  G --> H[Organizer shares the participation link]
  H --> I[Participant opens the link]
  I --> J{Event state?}
  J -->|not found / cancelled| X1[Error page with the reason]
  J -->|closed| X2[Votación cerrada]
  J -->|confirmed| X3[Fecha confirmada, no counts]
  J -->|open| K[Name if named · marks options · one preferred]
  K --> L{Still open when sent?}
  L -->|no| X2
  L -->|yes| M[Vote saved · thank-you + edit link]
  M --> N[Organizer opens the results]
  N --> O[Winners, alternatives, ties · provisional or final]
  O --> P[Organizer confirms an option]
  P --> Q{Recommended, voted and closed?}
  Q -->|not all| R[Explicit confirmation dialog]
  R --> S
  Q -->|yes| S[Confirmed: voting closed, participants see the date]
```

## 4. Email flow

```mermaid
sequenceDiagram
  autonumber
  participant O as Organizer
  participant API
  participant DB as PostgreSQL
  participant W as Email outbox (in the API)
  participant SMTP as Email provider

  O->>API: Create event / close voting / extend deadline
  API->>DB: One transaction: change + notification row (pending, scheduled_at)
  API-->>O: Success (does not wait for the email)
  loop Every 30 seconds
    W->>DB: Take due pending rows (FOR UPDATE SKIP LOCKED)
    W->>SMTP: Send (the row's message_id as Message-ID)
    alt accepted
      W->>DB: status = sent, sent_at
    else error or timeout
      W->>DB: attempts + 1, last_error, scheduled_at = later (growing wait)
      Note over W,DB: after the last automatic attempt, status = failed
    end
  end
  O->>API: Management page
  API-->>O: Email states (pending, sent, failed + "Reintentar")
  O->>API: Retry a failed email (management link or session)
  API->>DB: status = pending, scheduled_at = now
```

| Email | Trigger | Recipient | Rescheduled or removed when |
|---|---|---|---|
| Summary | Event created | Organizer email | Removed if the event is cancelled before it is sent |
| Voting closed | `closes_at` reached, or the organizer closes voting early (scheduled for now); once per closing | Organizer email | Rescheduled when the deadline is extended (set back to pending with the new closing instant, also once sent); removed when a date is confirmed before it is sent, or the event is cancelled |

The emails that carry a code (to sign in, to delete an account, to vote) are the only ones outside the queue: whoever asked is waiting for it, so the API sends it at once and answers a failure (`502`); the sign-in page then offers "Reenviar código". A row marked `sent` is never sent again for the same closing: only extending the deadline sets the "voting closed" row back to `pending` with the new closing instant, so that email is sent once per closing, while the summary is sent once per event. The unique (`event_id`, `type`) index keeps one row per event and type, reused, never a second one. Delivery is *at least once*: if the worker dies in the instant between the provider accepting an email and the row being marked `sent`, that one email can go out twice after the restart. This window is accepted; it cannot be closed with SMTP. The copy carries the same `Message-ID` (the row's `message_id`, kept across attempts and new each time the row is queued again, so each closing's "voting closed" is a new message), so mail clients can tell it is the same message, and some show it once. SMTP acceptance does not prove the email reached the inbox; the management page says "enviado", not "recibido".
