# ReadSphere

ReadSphere is a web-first reading app being built in phases from the Pagewise product specification. The current web preview implements the first storefront and reading experience using an original sample catalog.

## Run the web preview

Requirements: Node.js and pnpm.

```bash
pnpm install
pnpm -C apps/web dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`).

The preview includes:

- Responsive discovery page with genre browsing and book search.
- Book detail pages with original sample descriptions and ratings.
- A free-sample reading view with adjustable text size and a local bookmark.
- A sample shelf and read-list stored in this browser.
- A Space landing page for the later writing phase.

Sample titles, reader activity, and shelf state are local preview data only. Authentication, catalog APIs, EPUB files, purchases, rentals, and AI/audio services are not connected. No payment is taken.

## Checks

```bash
pnpm -C apps/web type-check
pnpm -C apps/web build
```

## Repository status

- `apps/web`: React, TypeScript, and Vite storefront/reader preview.
- `apps/api`: NestJS and Prisma scaffold; not yet connected to the preview.
- `apps/admin`: Vite scaffold; admin workflows are not implemented.
- `packages/`: reserved workspace directories; shared packages are not implemented yet.
- Mobile clients are not present in this checkout.

The intended product roadmap is recorded in the attached product specification. The current focus is the web MVP; backend catalog and entitlement APIs, production EPUB reading, authentication, and payment integrations remain future work.
