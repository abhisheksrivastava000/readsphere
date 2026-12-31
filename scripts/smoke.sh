#!/usr/bin/env bash
set -euo pipefail

# ReadSphere staging smoke test. Read-only: it does not change account or payment data.
# Usage:
#   API_URL=https://staging-api.example.com \
#   SMOKE_EMAIL=reader@example.com SMOKE_PASSWORD='...' \
#   SMOKE_BOOK_ID=<owned-book-id> \
#   ./scripts/smoke.sh
# Optional SMOKE_BOOK_ID checks that the signed-in account can read an owned book file.
# A full purchase-to-read check needs a manual test payment. See docs/LAUNCH.md.

API_URL="${API_URL:-http://localhost:3000}"
API_URL="${API_URL%/}"
command -v curl >/dev/null || { echo "curl is required." >&2; exit 1; }
command -v node >/dev/null || { echo "node is required." >&2; exit 1; }

fail() { echo "FAIL: $1" >&2; exit 1; }
pass() { echo "PASS: $1"; }

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
BODY="$TMP_DIR/body"
READ_BODY="$TMP_DIR/read"

status="$(curl -sS -o "$BODY" -w '%{http_code}' "$API_URL/health")" || fail "health endpoint is unreachable."
[[ "$status" == "200" ]] || fail "health returned HTTP $status: $(head -c 300 "$BODY")"
node -e 'const h=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(h.status!=="ok"||h.database!=="ok") process.exit(1)' "$BODY" \
  || fail "health is not ok: $(head -c 300 "$BODY")"
pass "health"

status="$(curl -sS -o "$BODY" -w '%{http_code}' "$API_URL/books?take=5")" || fail "catalog is unreachable."
[[ "$status" == "200" ]] || fail "catalog returned HTTP $status"
node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(!Array.isArray(b)) process.exit(1)' "$BODY" \
  || fail "catalog response is not a list"
pass "catalog"

status="$(curl -sS -o "$BODY" -w '%{http_code}' "$API_URL/payments/options?currency=USD")" || fail "payment options are unreachable."
[[ "$status" == "200" ]] || fail "payment options returned HTTP $status"
pass "payment options"

if [[ -z "${SMOKE_EMAIL:-}" || -z "${SMOKE_PASSWORD:-}" ]]; then
  echo "SKIP: signed-in checks need SMOKE_EMAIL and SMOKE_PASSWORD."
  exit 0
fi

export SMOKE_EMAIL SMOKE_PASSWORD
LOGIN_BODY="$TMP_DIR/login.json"
node -e 'process.stdout.write(JSON.stringify({email:process.env.SMOKE_EMAIL,password:process.env.SMOKE_PASSWORD}))' > "$LOGIN_BODY"
status="$(curl -sS -o "$BODY" -w '%{http_code}' -X POST "$API_URL/auth/login" \
  -H 'Content-Type: application/json' --data-binary @"$LOGIN_BODY")" || fail "login is unreachable."
[[ "$status" == "200" || "$status" == "201" ]] || fail "login returned HTTP $status"
TOKEN="$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(r.twoFactorRequired) process.exit(2); process.stdout.write(r.accessToken||"")' "$BODY" 2>/dev/null)" \
  || fail "this account uses two-factor authentication. Use a smoke-test account without 2FA."
[[ -n "$TOKEN" ]] || fail "login did not return an access token."
pass "signed-in login"

auth_get() {
  local path="$1"
  local label="$2"
  local code
  code="$(curl -sS -o "$BODY" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$API_URL$path")" || fail "$label is unreachable."
  [[ "$code" == "200" ]] || fail "$label returned HTTP $code"
  node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$BODY" || fail "$label returned invalid JSON"
  pass "$label"
}

auth_get "/me/profile" "profile"
auth_get "/me/library" "library"
auth_get "/me/rentals" "rentals"
auth_get "/me/subscription" "subscription"
auth_get "/me/notifications" "notifications"
auth_get "/me/search?q=test" "account search"

if [[ -n "${SMOKE_BOOK_ID:-}" ]]; then
  code="$(curl -sS -o "$READ_BODY" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" \
    "$API_URL/books/$SMOKE_BOOK_ID/read")" || fail "book read is unreachable."
  if [[ "$code" != "200" ]]; then
    fail "owned book read returned HTTP $code. Check SMOKE_BOOK_ID and the account entitlement."
  fi
  [[ -s "$READ_BODY" ]] || fail "owned book read returned an empty file."
  pass "owned book read"
fi

echo "Smoke test passed. Complete the manual purchase-to-read steps in docs/LAUNCH.md for payment coverage."
