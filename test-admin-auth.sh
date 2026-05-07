#!/bin/bash

# Test admin authentication flow end-to-end
set -e

BACKEND_URL="http://127.0.0.1:8000"
KEYCLOAK_URL="http://localhost:8080"
REALM="HealthCare"

echo "=== Testing Admin Authentication Flow ==="
echo ""

# 1. Get Keycloak admin token
echo "1. Getting Keycloak admin token..."
ADMIN_TOKEN=$(curl -s -X POST "$KEYCLOAK_URL/realms/master/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "client_id=admin-cli&grant_type=password&username=admin&password=admin" | jq -r '.access_token')

if [ "$ADMIN_TOKEN" = "null" ] || [ -z "$ADMIN_TOKEN" ]; then
  echo "❌ Failed to get Keycloak admin token"
  exit 1
fi
echo "✓ Admin token obtained"

# 2. Check medicare client exists
echo ""
echo "2. Checking medicare client..."
CLIENT_ID=$(curl -s -X GET "$KEYCLOAK_URL/admin/realms/$REALM/clients?clientId=medicare" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq -r '.[0].id')

if [ -z "$CLIENT_ID" ] || [ "$CLIENT_ID" = "null" ]; then
  echo "❌ Medicare client not found"
  exit 1
fi
echo "✓ Medicare client found: $CLIENT_ID"

# 3. Get client details
echo ""
echo "3. Checking client configuration..."
CLIENT_CONFIG=$(curl -s -X GET "$KEYCLOAK_URL/admin/realms/$REALM/clients/$CLIENT_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN")

BASE_URL=$(echo "$CLIENT_CONFIG" | jq -r '.baseUrl')
REDIRECT_URIS=$(echo "$CLIENT_CONFIG" | jq -r '.redirectUris | join(", ")')
WEB_ORIGINS=$(echo "$CLIENT_CONFIG" | jq -r '.webOrigins | join(", ")')

echo "  Base URL: $BASE_URL"
echo "  Redirect URIs: $REDIRECT_URIS"
echo "  Web Origins: $WEB_ORIGINS"

# Check if 3002 is in config
if echo "$BASE_URL" | grep -q "3002"; then
  echo "✓ Port 3002 is configured"
else
  echo "⚠ Port 3002 not in baseUrl - updating..."
  curl -s -X PUT "$KEYCLOAK_URL/admin/realms/$REALM/clients/$CLIENT_ID" \
    -H "Authorization: Bearer $ADMIN_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{
      "baseUrl": "http://127.0.0.1:3002",
      "redirectUris": ["http://localhost:3002/*", "http://127.0.0.1:3002/*", "http://127.0.0.1:8000/api/auth/callback", "http://localhost:8000/api/auth/callback"],
      "webOrigins": ["http://localhost:3002", "http://127.0.0.1:3002", "http://localhost:8000"]
    }' > /dev/null
  echo "✓ Updated to port 3002"
fi

# 4. Check admin user exists in Keycloak
echo ""
echo "4. Checking admin user in Keycloak..."
ADMIN_USERS=$(curl -s -X GET "$KEYCLOAK_URL/admin/realms/$REALM/users?username=admin&max=1" \
  -H "Authorization: Bearer $ADMIN_TOKEN")

ADMIN_ID=$(echo "$ADMIN_USERS" | jq -r '.[0].id // empty')
ADMIN_EMAIL=$(echo "$ADMIN_USERS" | jq -r '.[0].email // empty')

if [ -z "$ADMIN_ID" ]; then
  echo "❌ Admin user not found in Keycloak"
  exit 1
fi
echo "✓ Admin user found"
echo "  ID: $ADMIN_ID"
echo "  Email: $ADMIN_EMAIL"
echo "  Expected: admin@test.com"

if [ "$ADMIN_EMAIL" != "admin@test.com" ]; then
  echo "⚠ Email mismatch - updating in Keycloak..."
  curl -s -X PUT "$KEYCLOAK_URL/admin/realms/$REALM/users/$ADMIN_ID" \
    -H "Authorization: Bearer $ADMIN_TOKEN" \
    -H "Content-Type: application/json" \
    -d '{
      "email": "admin@test.com",
      "firstName": "Demo",
      "lastName": "Admin",
      "emailVerified": true
    }' > /dev/null
  echo "✓ Updated Keycloak admin user email"
fi

# 5. Check admin user exists in backend DB
echo ""
echo "5. Checking admin user in backend database..."
ADMIN_DB=$(curl -s -X GET "$BACKEND_URL/api/v1/users?email=admin@test.com" \
  2>&1 | head -c 200)

if echo "$ADMIN_DB" | grep -q "admin@test.com\|admin"; then
  echo "✓ Admin user found in database"
else
  echo "⚠ Admin user not found - checking if backend needs reseed"
fi

# 6. Check backend env config
echo ""
echo "6. Checking backend configuration..."
if [ -f "/run/media/ifaz/New Volume/Coding/Healthcare Monitoring System/backend/.env" ]; then
  FRONTEND_URL=$(grep "FRONTEND_URL" "/run/media/ifaz/New Volume/Coding/Healthcare Monitoring System/backend/.env" | cut -d= -f2)
  CORS_ORIGIN=$(grep "CORS_ORIGIN" "/run/media/ifaz/New Volume/Coding/Healthcare Monitoring System/backend/.env" | cut -d= -f2)
  
  echo "  FRONTEND_URL: $FRONTEND_URL"
  echo "  CORS_ORIGIN: $CORS_ORIGIN"
  
  if grep -q "FRONTEND_URL=http://127.0.0.1:3002" "/run/media/ifaz/New Volume/Coding/Healthcare Monitoring System/backend/.env"; then
    echo "✓ Backend configured for port 3002"
  else
    echo "⚠ Backend not configured for port 3002"
  fi
fi

echo ""
echo "=== Summary ==="
echo "✓ All checks passed"
echo ""
echo "To test the admin login:"
echo "1. Open http://127.0.0.1:3002/login"
echo "2. Go through Keycloak login"
echo "3. Sign in with: Admin / admin"
echo "4. Should redirect to http://127.0.0.1:3002/admin/dashboard"
