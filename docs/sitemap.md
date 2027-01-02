# qando — Sitemap

Every view has its own URL and can be opened directly (deep link). Paths are in English, like the code; the UI texts live in separate translation catalogues (`es.json` in v1, `en.json` later), so the paths do not change with the language. Views marked **private** need a session; the others are opened with a capability link (see *What each link allows* in `user-stories.md`) or by anyone.

## Map

```mermaid
flowchart TD
  landing["/ — Qué es qando<br/>(a signed-in browser goes on to /new)"]
  home["/new — Crear evento<br/>(wizard: details → dates → times → summary → email)"]
  code["Código de verificación<br/>(state of /new, first event of a browser)"]
  done["¡Hecho!<br/>(state of /new: links and share buttons)"]
  signin["/sign-in — Entrar<br/>(Google, or email → code)"]
  mine["/my-events 🔒"]
  connected["/connected-apps 🔒"]
  manage["/manage/:eventId — Gestionar<br/>(management link or owner session)"]
  editopts["/manage/:eventId/options — Editar opciones<br/>(only while open and nobody but the organizer has voted)"]
  ownvote["/manage/:eventId/vote — Votar, el organizador<br/>(only while open)"]
  results["/results/:resultsId — Resultados"]
  vote["/vote/:eventId — Votar"]
  myvote["/vote/:eventId/my-vote — Editar mi voto<br/>(private edit link)"]
  notfound["* — Página no encontrada"]
  privacy["/privacy — Privacidad y condiciones"]
  assistants["/assistants — qando en tu IA"]

  landing --> home
  landing --> signin
  landing --> privacy
  landing --> assistants --> privacy
  home --> code --> done
  home -->|signed in| done
  done --> vote
  done --> manage
  done --> ownvote
  home --> signin
  signin --> mine
  mine --> manage
  mine -->|account menu| connected
  manage --> editopts
  manage --> ownvote
  ownvote -->|once voted| manage
  manage -->|no link, no session| signin
  manage --> results
  vote --> myvote
  vote -->|new tab| privacy
  signin -->|new tab| privacy
  home -->|email step, new tab| privacy
  mine -->|account menu| privacy
```

## Routes

| Route | View | Access | States |
|---|---|---|---|
| `/` | The landing: what qando is, how it works and how to connect an AI assistant | Public; a signed-in browser goes on to `/new`, without it showing | — |
| `/new` | Create an event (wizard), code screen, "¡Hecho!" | Public; creating needs a verified email (code or session) | Wizard steps, code sent, wrong/expired code, done |
| `/sign-in` | Sign in: with Google, or email, then code | Public | Code sent, wrong/expired code; returns to the page that asked for it; opened by an application's request to connect, goes on with that request once signed in |
| `/my-events` | List of my events (title, state, deadline) | **Private** | Loading, empty ("Aún no has creado ningún evento"), error, list |
| `/connected-apps` | Apps conectadas: the assistants the account connected, each with "Desconectar" | **Private**; reached from the account menu | Loading, none connected (how to connect one), error, list |
| `/vote/:eventId` | Voting page | Participation link | Open (vote or edit own vote; in an event with a list of who votes, the card that asks for the person's own link, unless this browser has opened one; with the session of the event's owner, the organizer's own vote, as in `/manage/:eventId/vote`), closed, confirmed, cancelled, not found, could not load |
| `/vote/:eventId/my-vote` | Vote as somebody on the event's list, or edit my vote from another browser | Participation link + the token of the person's own link, or a vote-edit token | As above, opened on the voter's answers; under their name on the list |
| `/results/:resultsId` | Results | Results link (the management page shows it) | No votes, provisional, final, confirmed, cancelled, not found |
| `/manage/:eventId` | Management page: links, deadline (the creation's day · month · year selects, from today to twelve months ahead in the event's time zone; close now), confirm a date, email states and retry, cancel | Management link or owner session | Open, closed (pending confirmation), confirmed, cancelled (the card with `Se ha cancelado "{title}".` and its share row, every time it is opened), sign in (no stored management link and no live session: asks for the code and comes back to the event), access refused |
| `/manage/:eventId/options` | Edit options: the wizard from the dates step, without the deadline step; it saves on the times step's summary when the dates have times, otherwise on the dates step, and "Volver sin guardar" always goes back to the management page. A reload starts again from the stored options (no draft) | Management link or owner session; only while voting is open and nobody but the organizer has voted | Editing, past options dropped (a line names them), a line that says that saving deletes the organizer's vote (when there is one), rejected because a vote arrived or another device saved first (back to the management page with a message), rejected because the event was cancelled or confirmed meanwhile (its cancelled card or confirmed date) |
| `/manage/:eventId/vote` | The organizer's own vote, without a first step: the days, every option available or the vote already sent, and the times | Management link or owner session; only while voting is open | Voting, options replaced meanwhile (the new ones, with a notice), done (the participation link to share, and back to the management page), could not load; without access, or with voting ended, back to the management page, which shows why |
| `/privacy` | Privacidad y condiciones: what qando keeps, what for, how long, who else handles the data, cookies, how to see or delete one's data, and the terms of use | Public, signed in or not; reached from the account menu, and in a new tab from the vote's first step, the sign-in page and the wizard's last step | — |
| `/assistants` | qando en tu IA: how to connect Claude and ChatGPT, what to ask for, what an assistant can do and cannot, what to do when something fails, and the support contact | Public, signed in or not; reached from the landing, and the documentation address in the assistants' lists | — |
| `*` | Page not found | Public | — |

Confirming a date, cancelling and closing voting are dialogs on the management page, not separate routes. The account's name has no page: the header's account menu shows it over the email and changes it there.

## How the links carry their tokens

| Link | Example | Why |
|---|---|---|
| Participation | `/vote/k3Jd9…` | The event ID is itself the unguessable token; it stays in the address bar so participants can share it again. |
| Results | `/results/Qw7p2…` | Its own unguessable ID, different from the event ID. The organizer may share it, so it stays visible. |
| Management | `/manage/k3Jd9…#t=Zx81…` | The management token goes in the fragment (`#t=`): browsers never send it to a server, so it does not appear in logs or referrers. The app stores it for that event until the browser signs out, removes it from the address bar and sends it in a request header. |
| Vote edit | `/vote/k3Jd9…/my-vote#t=Hy4m…` | Same as management. |

The event ID alone in `/manage/:eventId` grants nothing: without a stored management token or a live session the page asks to sign in with the code and then comes back to the event; a wrong token or another account's session shows "No tienes acceso a este evento".

## Guards

- **Private routes** (`/my-events`, `/connected-apps`): without a session they redirect to `/sign-in` and continue to the requested page after sign-in.
- **Management routes:** the page loads only if the API accepts the stored management token or the session; without either it asks to sign in and comes back, with one that does not manage the event it shows the access-refused state, and on a cancelled event any of them shows the cancelled card. The API repeats the check on every request.
- **Edit options:** if anybody but the organizer has voted, or the event is closed or confirmed, the route returns to the management page with the explanation.
- **The organizer's vote:** if voting has ended, or nothing in the browser manages the event, the route returns to the management page, which shows why or asks to sign in.
