# 0030. The checks' stand-ins kept up for a person: one command beside `pnpm dev:web`, its variables lent in a block of the env file

- **Status:** Proposed. It takes effect when the change that adds it is merged.
- **Date:** 22 December 2026
- **Deciders:** the founder's coordinator, who briefed the item (reuse what the checks start; the env
  file as `pnpm stack:env --write` has it; fixed ports; nothing of a person's overwritten; no word of
  the app changed) and reviews it. Claude as the implementer, who decided the rest. Nothing here is
  seen by a visitor or by a person using the app, so nothing was put to Vittoria (founder).
- **Scope:** [issue 119](https://github.com/ChronosSF/scena/issues/119): publishing, the emails and
  deletion tried by hand on a developer's machine. How to use it is in the README ("Publishing, the
  emails and Pro by hand").

## Context

`pnpm dev:web` had the local Supabase stack and nothing else. What publishing, the emails, Pro and
domains ask existed only inside a run of `pnpm verify:web` (`startPublishing`), and went with it.

## Decision 1: the same start, for the checks and for a person

`startPublishing` moved from the pipeline's checks to `tools/stand-ins.ts`, which is also the command,
`pnpm dev:stand-ins`, as `tools/stack.ts` is both. The checks call it as they did. The command gives it
two things they do not: the host a page is opened at, and the stand-ins' port. A pointer is kept two
seconds in both ([ADR 0029](0029-checks-side-by-side.md), Decision 2).

The mail is read at `/mail` on the stand-ins' own server, as plain text, which the emails are: nothing
in one can be markup there.

## Decision 2: a block in `apps/web/.env.local`, there only while the command runs

- **The file is the one the stack's variables are in**, so there is one place to look. The block goes at
  its end, between two marked lines, and comes out to the byte. `next dev` reads the file again when it
  changes, and drops what its modules had read, so `pnpm dev:web` takes the variables up and gives them
  back without a restart.
- **It comes out however the process ends**: Ctrl+C, a closed terminal, `kill`, an error. **After
  `kill -9` or a power cut it stays**, and a publish says that the links could not be checked, nothing
  being at its addresses. The next start replaces it, and its second line says so to whoever opens the
  file. A `kill -9` leaves the Worker's two `workerd` processes running as well, holding nothing a person
  needs and neither of the two ports; no later start stops them, and the README says how to find and stop
  them. A second process to watch the first was not thought worth it.
- **It never stands over a value of a person's.** A value for one of its variables, in the shell or in any
  of the four env files `next dev` reads, stops the command before it writes, and it says which and
  where, by name. `NODE_ENV=production` stops it before it starts anything.
- **Every variable is given, each service's address among them**, since one left out would send the app to
  the real service. `apps/web/test/stand-ins.test.ts` holds the block to what the app's own readers of
  the environment ask for, and to `.env.example`.
- **What it costs**: `next start` reads the file too. The servers the checks start name every variable
  themselves; the one with no sign-in now names billing's as well (`NO_SIGN_IN`, `tools/web-server.ts`),
  since every page's policy says where Stripe is.

Not chosen: `.env.development.local`, which only `next dev` reads, and which would spare that cost: the
stack's variables would then be in one file and these in another, the second winning over the first. Nor
starting `dev:web` from the command, a second way to start the app.

## Decision 3: ports 3101 and 3102, and the page at 127.0.0.1

Beside `dev:web`'s 3100, below the tools' own (3193, 3194, and the checks' from 3200) and the range Linux
takes for outgoing connections. Both answer this machine alone. A port that is taken stops the command,
which says which.

A page is at `http://127.0.0.1:3101/<address>`, while the app is at `localhost`: a browser sends a host's
cookies to every port of it, and a published page is never to be sent the app's. Wrangler's harness takes
no port of one's choosing, so 3101 passes each connection on to the one it was given.

The app still says `scena.example/<address>`, and its links lead there. That host is a constant of the
scene package, written into every published page; a switch for it would change what is published, for a
developer's sake.

## What it does not do

The README lists it: nobody plays the DNS for a domain, every link is found safe, visits are not
counted, Pro never renews. The checks bring each of those about through the stand-ins' own objects. The
pages are in the Worker's memory and go when it stops, while the database says they are published; each
comes back at the next publish of a change.

No check starts the command itself, since it writes the env file of whoever runs it. It was tried by hand
on 22 December 2026, as the README says it, with `pnpm dev:web` started before it and after it.
