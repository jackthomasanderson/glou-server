# Contributing to Glou

*[Version française](CONTRIBUTING_FR.md)*

This document explains how to propose changes to Glou.

## Ways to contribute

- Report a bug: open a [bug report](https://github.com/jackthomasanderson/glou-server/issues/new?template=bug_report.yml).
- Suggest a feature: open a [feature request](https://github.com/jackthomasanderson/glou-server/issues/new?template=feature_request.yml).
- Ask a question: use [Discussions](https://github.com/jackthomasanderson/glou-server/discussions), not the issue tracker.
- Report a vulnerability: see [SECURITY.md](SECURITY.md). Never open a public issue for security problems.

## Project layout

| Path | Stack |
| --- | --- |
| `api/` | Node.js + TypeScript, Express, Prisma, PostgreSQL, Zod, Vitest |
| `web/` | Next.js (App Router), React Query, Tailwind CSS, HeroUI, Vitest |
| `shared/` | TypeScript contracts read by both `api/` and `web/` (no dependencies) |
| `docs/wiki/` | User documentation (FR/EN) |
| `docker-compose*.yml` | Local dev and self-hosted stack |

## Development setup

Prerequisites: Docker (for the database) and Node.js 24.

The API and the web app run from your local source; Docker only runs the PostgreSQL database, published on this machine (`127.0.0.1:5432`). From the repository root, in three terminals:

```bash
# 1. The database
cp .env.example .env
docker compose -f docker-compose.dev.yml up -d

# 2. The API, on http://localhost:3001 (check http://localhost:3001/health)
cd api
cp .env.example .env          # development settings: NODE_ENV=development, the database above
npm ci
npm run db:generate           # Prisma client
npm run db:migrate            # create or update the schema
npm run dev

# 3. The web app, on http://localhost:3000 (it forwards /api to the API on port 3001)
cd web
npm ci
npm run dev
```

`api/.env` is only read when running from `api/`. It accepts the public example secrets because `NODE_ENV=development`: keep it on your machine. If you change `DB_USER`, `DB_PASSWORD` or `DB_NAME` in the root `.env`, or if port 5432 is already taken (change the left-hand port in `docker-compose.dev.yml`), update `DATABASE_URL` in `api/.env` to match. Run `npm run db:migrate` again after pulling a change that adds a migration.

To try the published images of the `dev` branch instead of your code (the `:beta` images, listening on the same ports, so stop `npm run dev` first): `docker compose -f docker-compose.dev.yml --profile images up -d`. They run in development mode too, where the example secrets are accepted, and only listen on this machine.

**Shared contracts.** `shared/` holds the TypeScript contracts both packages read: response shapes, value lists, rule constants. Import them instead of redeclaring them — by relative path in `api/` (`../../../shared/auth`), as `@shared/auth` in `web/`. Files there import nothing but each other: no npm package, no Prisma, no zod. To build an image by hand, pass the folder as a named context: `docker build --build-context shared=./shared ./api`.

## Branching and pull requests

- The default integration branch is **`dev`**. Branch from `dev` and open your PR **against `dev`**, not `main`.
- `main` tracks released code; `dev` is promoted to `main` by the maintainer.
- Keep PRs focused. One logical change per PR.
- Use a descriptive branch name, e.g. `fix/world-map-basemap` or `feat/csv-import`.
- Fill in the PR template checklist.
- Answer **How to verify** and **Same pattern elsewhere** in the PR body. These two are the ones a
  reviewer cannot reconstruct on their own: the first says how to see the linked issue is really
  resolved (a command, a test, a journey), the second says where else you looked for the same
  problem and what you found. They are required even when you supply the body yourself with
  `gh pr create --body` or `--body-file`, which skips the template altogether (#465).

## Versioning

Glou uses Calendar Versioning: `YYYY.MM[.PATCH]` (e.g. `2026.10.0`), not semver — there is no API-compatibility contract to signal, and no automated semantic-release. `api/package.json` and `web/package.json` always carry the same version.

On every promotion of `dev` to `main` (a maintainer action):

1. Bump both `package.json` files to the current `YYYY.MM.0`, or increment `PATCH` if a release already happened this calendar month.
2. Move `CHANGELOG.md`'s "Unreleased" section under a new `## vYYYY.MM[.PATCH] - YYYY-MM-DD` heading, and the `## Upcoming` / `## À venir` notes of `api/release-notes/RELEASE_NOTES.en.md` and `.fr.md` under a new `## vYYYY.MM[.PATCH]` heading in both files, leaving both upcoming sections empty.
3. Tag `main` at that commit: `git tag vYYYY.MM[.PATCH] && git push origin vYYYY.MM[.PATCH]`.
4. CI (`docker-publish.yml`) publishes that same version as an additional image tag on `main`, next to `latest`.

## Quality gates

CI (`.github/workflows/docker-publish.yml`) runs on every push to `dev` and `main` and **must be green** before a merge. Run the same checks locally:

```bash
# api/
npm run typecheck      # tsc --noEmit — strict, no `any`
npm run lint           # eslint
npm test               # vitest

# web/
npm run lint
npm test

# e2e/
npm run typecheck      # the Playwright specs are type-checked too
```

### Coding conventions

- TypeScript strict everywhere. `any` is not accepted: type it properly or use `unknown` with a narrowing guard.
- Business naming in English, explicit: `fillingLevel`, `peakMaturity`, not abbreviations.
- Every API input is validated with Zod. Responses are not: their shapes are TypeScript types, shared through `shared/` when the web app reads them.
- Database writes that touch multiple tables go through a Prisma `$transaction`.
- API routes never answer a 500 themselves: let errors reach the error middleware (`api/src/middleware/error.middleware.ts`), which answers 503 `DATABASE_UNAVAILABLE` during a database outage and 400 `VALIDATION_ERROR` for a Zod error. Keep a `catch` only to map a business refusal (`notFound`, `conflict`, `badRequest` from `api/src/lib/errors.ts`), and never send an exception's message to the client.
- Frontend state uses React Query with stale-while-revalidate; invalidate related caches after every successful mutation. Every cache key comes from `web/lib/queryKeys.ts` (`qk`), never a literal array (ESLint refuses one elsewhere), so an invalidation by prefix reaches every query it should.
- Every API call from the web app goes through `web/lib/api.ts` (`request`, `requestJson` or `client`), which sends the session cookie, sets the 15 s deadline and reads the API's error codes. ESLint refuses `fetch` anywhere else.
- Match the style of the surrounding code (naming, comments, structure).

### Data model invariants

These rules hold across the whole codebase; a change that breaks one is a bug, not a style choice.

- **One shared inventory per instance.** A Glou deployment has a single inventory shared by all its members; there is no per-user cellar. Every authenticated member can read and write all cellars, families and items.
- **`userId` on inventory is an audit field, never an access filter.** On `Cellar`, `Product`, `InventoryItem`, `TastingNote`, `InventoryCountSession`, `BudgetEnvelope`, `HumidorReading` and `Collection` it records who created the row. Never filter or restrict inventory reads or writes by `userId`, and never delete shared rows because their creator left: deleting a member re-attributes them to the deleting admin (`Collection` keeps no author, `SET NULL`).
- **Personal entities are the exception.** `ConsumptionGoal`, `WishlistItem`, `BulkPreset` and `ScanJob` belong to one member and are filtered by `userId` on purpose; an account deletion deletes them (`api/src/services/account-deletion.service.ts`). Computing a personal aggregate from the shared inventory (for example "what did I drink this month") is fine as long as it never hides inventory from anyone.
- **Family, group, sub-item.** A family (`Product`) holds the description of a wine, spirit or cigar (producer, name, vintage, peak, notes, photo, collections). Its physical bottles or cigars are `InventoryItem` rows: a group of N identical items (`quantity`), or a sub-item (`quantity = 1`, `parentItemId` pointing to the group it came from) once one has its own state (opened, finished, partly smoked). Never assume "one row = one bottle".
- **Count through `itemUnits`.** Every count, value or spend goes through the pure helpers in `shared/units.ts` (`itemUnits` and friends), never `count(*)` or a sum of `quantity` over rows. "In stock" is `IN_STOCK_ITEM_FILTER` (`api/src/lib/finished-item.ts`); do not rebuild that scope by hand.
- **Shared contracts live in `shared/`.** A type or constant read by both `api/` and `web/` is declared once in `shared/` (no dependencies, no Zod, no Prisma types) and never copied by hand.
- **Migrations only go forward.** Change the schema with Prisma Migrate; there is no "down" migration. The API takes a backup before applying pending migrations, and going back means restoring it.

### Internationalisation

Every user-facing string needs a structured i18n key with **both** a French and an English value. Keep the FR/EN JSON files in sync; the JSON must stay valid.

### Release notes

A change users will notice adds, next to its `CHANGELOG.md` entry, one plain-text line under `## Upcoming` in `api/release-notes/RELEASE_NOTES.en.md` and the same line under `## À venir` in `RELEASE_NOTES.fr.md`, in the same section (Points of attention, Security, New, Improved, Fixed, Removed). Administrators read them in the **What's New?** window after an update, so write for them, shorter than the changelog; points of attention only say what is left to do *after* the update. `npm test` in `api/` fails if the two files do not have the same releases, sections and number of notes.

### Tests

Add or update tests for the behaviour you change. The priority is the journeys that cross screens or go from the interface to the database, where mocked unit tests do not look and where past defects shipped (#492): filters carried by the URL from one page to another, adding a wine you already have, a guest's writes through a shared link, search, and bulk actions. Cover them with a Playwright spec in `e2e/tests/` (see `audit-journeys.spec.ts`), or at the API level when that is where the behaviour lives.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/): `type: summary`, e.g. `fix: bottles page ignored the user's language preference`. Common types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.

Public repo: never reference secrets, `.env` contents, or files that are gitignored in commit messages, PR descriptions, or issue comments.

## License

Glou is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE). Before your first pull request can be merged, sign the [Contributor License Agreement](CLA.md): the CLA assistant bot comments on the pull request with a link, and one signature covers your later contributions under that CLA version. You keep the copyright in your work, but you grant the maintainer a broad, irrevocable licence to use it and to license it to others under any terms, including commercial and proprietary ones. Read the CLA before signing. If your employer or another organisation may have rights in your work, it must authorise your contribution in writing (CLA section 7). A new version of the CLA must be signed again for later contributions.
