# Assumptions

This document records all assumptions made while designing and implementing the **ReadSphere** cross‑platform e‑book store and reader.

## General
- Development will be done on a macOS workstation with Docker installed.
- All services run locally via `docker-compose up`.
- No external cloud services are required for the initial MVP; S3‑compatible storage is provided by MinIO.
- The codebase follows the monorepo structure defined in the master prompt (see Section 2).

## Technology Choices
- **TypeScript** is used for every component (frontend, backend, shared packages).
- **React 18 + Vite** for the web UI. Next.js is not used to keep the stack simple for the MVP.
- **Capacitor** wraps the same React code for Android & iOS.
- **NestJS** provides the REST API.
- **PostgreSQL 16** with **Prisma** ORM.
- **Redis + BullMQ** for background jobs.
- **MinIO** as local S3 replacement.
- **epub.js** and **PDF.js** for the reader.

## Operational Assumptions
- Secrets are stored in environment variables; a `.env.example` file is provided.
- All third‑party credentials (Razorpay, Stripe, Firebase, etc.) are placeholders for the MVP.
- Payment flow will use **WEB_ONLY_PURCHASE** mode initially (customers buy on the website; mobile apps are library‑only).
- DRM is limited to the layered protection model described in Section 6 of the master prompt.

## Scope for MVP (Phase 1)
- Admin panel with basic book upload (single file, no chunked upload).
- Customer web storefront with browsing, search, cart, checkout (Razorpay test mode only).
- Reader supporting EPUB reflowable format only.
- Basic user authentication (email/password, Google OAuth, optional 2FA for admins).
- Offline download and reading sync limited to a single device.

## What Will Be Added in Later Phases
- Full chunked resumable uploads, antivirus scanning, EPUB validation.
- PDF support, fixed‑layout EPUB, CBZ comics.
- Mobile in‑app purchases (IAP) and hybrid purchase mode.
- Multi‑device sync with conflict resolution.
- Advanced DRM features (watermarking, license renewal).
- Internationalization beyond English.
- Subscription model, lending, AI features, etc.

*All assumptions are documented here and will be updated as the project evolves.*