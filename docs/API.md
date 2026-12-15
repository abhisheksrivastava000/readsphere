# API Reference

## Authentication

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/auth/register` | Register a new user. Body: `{ "email": string, "password": string }`. Returns `{ accessToken, refreshToken }`.
| `POST` | `/auth/login` | Log in an existing user. Same body shape as register. Returns `{ accessToken, refreshToken }`.
| `POST` | `/auth/refresh` | Exchange a valid refresh token for a new access/refresh pair. Body: `{ "refreshToken": string }`. Returns `{ accessToken, refreshToken }`.

## User

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/me/profile` | Returns the authenticated user's profile (`id`, `email`, `role`). Requires `Authorization: Bearer <accessToken>`.

## Books (Protected)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/books/:id` | Retrieve a single book by its UUID. Returns the Prisma `Book` record. Requires JWT auth.
| `GET` | `/books` | List all books. Returns an array of `Book` objects. Supports optional pagination query params `skip` and `take`. Requires JWT auth.

### Example Request (single book)
```bash
curl -H "Authorization: Bearer $ACCESS_TOKEN" http://localhost:3000/books/123e4567-e89b-12d3-a456-426614174000
```

### Example Response (single book)
```json
{
  "id": "123e4567-e89b-12d3-a456-426614174000",
  "title": "Sample Book",
  "subtitle": null,
  "description": "A sample e‑book for development testing.",
  "isbn": null,
  "publishedAt": null,
  "createdAt": "2026-11-01T12:00:00.000Z",
  "updatedAt": "2026-11-01T12:00:00.000Z",
  "files": []
}
```

### Example Request (list)
```bash
curl -H "Authorization: Bearer $ACCESS_TOKEN" "http://localhost:3000/books?skip=0&take=10"
```

### Example Response (list)
```json
[
  {
    "id": "...",
    "title": "Sample Book",
    "author": "..."
  }
]
```

## Audiobooks (Protected)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/audiobooks/generate` | Sends supplied book text to ElevenLabs and returns an MP3 attachment. Requires JWT auth and an `ELEVENLABS_API_KEY` configured on the API server. |

### Generate an audiobook

The request body requires the source `text` and an ElevenLabs `voiceId`. Text up to 500,000 characters is split into provider-sized requests. The text is sent to ElevenLabs for synthesis; the API key is never sent to the browser.

```bash
curl -X POST http://localhost:3000/audiobooks/generate \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"The book text to narrate.","voiceId":"YOUR_ELEVENLABS_VOICE_ID"}' \
  --output audiobook.mp3
```

---

## Administration (Admin and Super Admin)

All `/admin` endpoints require a bearer access token and an `ADMIN` or `SUPER_ADMIN` role.
Book uploads accept one PDF or EPUB file, up to 50 MB. Files are stored in the configured
MinIO/S3 bucket; the upload must have the matching file extension and file signature.
Set a unique `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `infra/.env` before running the seed
script to create or rotate the super-admin account.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/admin/stats` | Counts books, users, posts, and comments. |
| `GET` | `/admin/books` | List catalog books and file formats. |
| `POST` | `/admin/books` | Create a book with multipart fields `title`, optional `subtitle`, `description`, `isbn`, `publishedAt`, and required `file`. |
| `DELETE` | `/admin/books/:id` | Remove a book, its file metadata, stored files, and library entries. |
| `GET` | `/admin/users` | List users without password or token data. |
| `PATCH` | `/admin/users/:id/block` | Block an account. Blocked users cannot sign in or use protected API routes. |
| `PATCH` | `/admin/users/:id/unblock` | Restore an account. |
| `GET` | `/admin/posts` | List the latest 100 posts with author and comment count. |
| `DELETE` | `/admin/posts/:id` | Delete a post and its comments. |
| `GET` | `/admin/comments` | List the latest 100 comments with author and post. |
| `DELETE` | `/admin/comments/:id` | Delete a comment. |

Post and comment records are persisted in the API database. The current web preview's
community content is stored locally in the browser and is not included in API moderation.

Configure `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, and `MINIO_BUCKET`
for file uploads.

Apply database changes before starting the API:

```bash
pnpm --filter api exec prisma migrate deploy
```

## Error handling

All error responses follow the RFC 7807 *problem+json* format, e.g.:
```json
{
  "type": "https://example.com/problems/invalid-credentials",
  "title": "Invalid credentials",
  "status": 401,
  "detail": "The provided email or password is incorrect."
}
```

---

## Future endpoints (TODO)
- `POST /books` – upload a new book (admin only).
- `PUT /books/:id`, `DELETE /books/:id` – manage books.
- Order, cart, checkout, etc.
