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
