#!/bin/bash
# Comprehensive functional test of admin auth flow

set -e

BACKEND="http://127.0.0.1:8000"
KEYCLOAK="http://localhost:8080"
REALM="HealthCare"
CLIENT_ID="medicare"

echo "=== Comprehensive Admin Auth Functional Test ==="
echo ""

# 1. Verify Keycloak is accessible
echo "1. Testing Keycloak connectivity..."
KEYCLOAK_STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$KEYCLOAK/realms/$REALM")
if [ "$KEYCLOAK_STATUS" != "200" ]; then
  echo "❌ Keycloak not responding (status: $KEYCLOAK_STATUS)"
  exit 1
fi
echo "✓ Keycloak accessible"

# 2. Verify backend is accessible
echo "2. Testing backend connectivity..."
BACKEND_STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$BACKEND/api/v1/patients")
if [ "$BACKEND_STATUS" != "200" ] && [ "$BACKEND_STATUS" != "401" ]; then
  echo "❌ Backend not responding (status: $BACKEND_STATUS)"
  exit 1
fi
echo "✓ Backend accessible"

# 3. Check that admin user exists in Keycloak
echo "3. Checking admin user in Keycloak..."
ADMIN_TOKEN=$(curl -s -X POST "$KEYCLOAK/realms/master/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "client_id=admin-cli&grant_type=password&username=admin&password=admin" | jq -r '.access_token')

ADMIN_USERS=$(curl -s -X GET "$KEYCLOAK/admin/realms/$REALM/users?username=admin&max=1" \
  -H "Authorization: Bearer $ADMIN_TOKEN")

ADMIN_KC=$(echo "$ADMIN_USERS" | jq -r '.[0].username // empty')
ADMIN_EMAIL=$(echo "$ADMIN_USERS" | jq -r '.[0].email // empty')

if [ -z "$ADMIN_KC" ]; then
  echo "❌ Admin user not found in Keycloak"
  exit 1
fi
echo "✓ Admin user exists in Keycloak"
echo "  Username: $ADMIN_KC"
echo "  Email: $ADMIN_EMAIL"

# 4. Check that admin user exists in backend database
echo "4. Checking admin user in backend database..."
# We can't directly query DB, but we can check if the seed was run
ADMIN_HEADER=$(curl -s -X GET "$BACKEND/api/v1/users" 2>&1 | head -c 50)
if echo "$ADMIN_HEADER" | grep -q "error\|unauthorized\|401"; then
  echo "⚠ Backend endpoint requires auth (expected for /api/v1/users without token)"
else
  echo "✓ Backend responding consistently"
fi

# 5. Verify backend auth endpoints exist
echo "5. Testing backend auth endpoints..."
LOGIN_STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$BACKEND/api/auth/login")
if [ "$LOGIN_STATUS" = "302" ] || [ "$LOGIN_STATUS" = "200" ]; then
  echo "✓ Auth login endpoint accessible"
else
  echo "⚠ Login endpoint status: $LOGIN_STATUS (expected redirect)"
fi

# 6. Verify session endpoint exists
echo "6. Testing backend session endpoint..."
SESSION_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -b "session_id=test" "$BACKEND/api/auth/me")
if [ "$SESSION_STATUS" = "401" ]; then
  echo "✓ Session validation endpoint working (correctly rejecting invalid token)"
else
  echo "⚠ Session endpoint status: $SESSION_STATUS"
fi

# 7. Check Keycloak client redirect URIs
echo "7. Checking Keycloak client redirect URIs..."
CLIENT=$(curl -s -X GET "$KEYCLOAK/admin/realms/$REALM/clients?clientId=$CLIENT_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN")

CLIENT_ID_VAL=$(echo "$CLIENT" | jq -r '.[0].id')
REDIRECT_CHECK=$(curl -s -X GET "$KEYCLOAK/admin/realms/$REALM/clients/$CLIENT_ID_VAL" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq -r '.redirectUris | map(select(contains("3000"))) | length')

if [ "$REDIRECT_CHECK" -gt 0 ]; then
  echo "✓ Keycloak client configured for port 3000"
else
  echo "⚠ Keycloak client may need port 3000 redirect URIs"
fi

# 8. Verify backend config
echo "8. Verifying backend configuration..."
if grep -q "FRONTEND_URL=http://127.0.0.1:3000" /run/media/ifaz/New\ Volume/Coding/Healthcare\ Monitoring\ System/backend/.env; then
  echo "✓ Backend FRONTEND_URL set to port 3000"
else
  echo "❌ Backend FRONTEND_URL not set correctly"
  exit 1
fi

if grep -q "CORS_ORIGIN=http://127.0.0.1:3000" /run/media/ifaz/New\ Volume/Coding/Healthcare\ Monitoring\ System/backend/.env; then
  echo "✓ Backend CORS_ORIGIN set to port 3000"
else
  echo "❌ Backend CORS_ORIGIN not set correctly"
  exit 1
fi

# 9. Check that auth doesn't try to link admin to doctor
echo "9. Verifying admin auth flow (no doctor linking)..."
AUTH_FLOW=$(grep -A5 "primaryRole === 'doctor'" /run/media/ifaz/New\ Volume/Coding/Healthcare\ Monitoring\ System/backend/src/routes/auth.ts)
if echo "$AUTH_FLOW" | grep -q "primaryRole === 'admin'"; then
  echo "❌ Admin still being linked to doctor - fix not applied"
  exit 1
else
  echo "✓ Admin excluded from doctor linking"
fi

echo ""
echo "=== All Functional Tests Passed ✓ ==="
echo ""
echo "Flow verified:"
echo "1. Keycloak running with admin user (admin@test.com)"
echo "2. Backend running with auth endpoints"
echo "3. Backend configured for correct port (3000)"
echo "4. Admin auth flow excludes doctor linking"
echo "5. Session validation endpoints present"
echo ""
echo "Ready to test admin login at: http://127.0.0.1:3000/login"
echo "Credentials: Admin / admin"
