#!/bin/bash
# Integration test: Admin login flow

BACKEND="http://127.0.0.1:8000"
FRONTEND="http://127.0.0.1:3002"

echo "=== Admin Login Integration Test ==="
echo ""

# Test 1: Backend is responding
echo "1. Testing backend connectivity..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$BACKEND/api/v1/patients")
if [ "$STATUS" = "401" ] || [ "$STATUS" = "200" ]; then
  echo "✓ Backend responding"
else
  echo "❌ Backend not responding (status: $STATUS)"
  exit 1
fi

# Test 2: Frontend is responding
echo "2. Testing frontend connectivity..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$FRONTEND/")
if [ "$STATUS" = "200" ]; then
  echo "✓ Frontend responding"
else
  echo "❌ Frontend not responding (status: $STATUS)"
  exit 1
fi

# Test 3: Auth endpoints exist
echo "3. Testing auth endpoints..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" "$BACKEND/api/auth/login")
if [ "$STATUS" = "302" ] || [ "$STATUS" = "200" ]; then
  echo "✓ Auth endpoint responding"
else
  echo "❌ Auth endpoint not working (status: $STATUS)"
fi

# Test 4: Session store after login (manually would need browser)
echo ""
echo "=== Manual Test Steps ==="
echo "1. Open $FRONTEND/login in browser"
echo "2. Clear any auth cookies first:"
echo "   document.cookie = 'auth-token=; path=/; max-age=0'"
echo "   localStorage.removeItem('auth-storage')"
echo "3. Click 'Sign in with Credentials'"
echo "4. Use credentials: Admin / admin"
echo "5. Should redirect to $FRONTEND/admin/dashboard"
echo ""
echo "6. Once logged in, run this in console:"
echo "   document.cookie  // Should show auth-token"
echo "   await fetch('$BACKEND/api/auth/me', {credentials:'include'}).then(r=>r.json()).then(console.log)"
echo ""
