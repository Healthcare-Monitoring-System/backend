#!/usr/bin/env bash

set -euo pipefail

NAMESPACE="${NAMESPACE:-d2}"
ARGO_NAMESPACE="${ARGO_NAMESPACE:-argocd}"
ARGO_APP_NAME="${ARGO_APP_NAME:-backend}"
DEPLOYMENT_NAME="${DEPLOYMENT_NAME:-backend-api}"
SERVICE_URL="${SERVICE_URL:-https://api.medipulse.life}"
ENDPOINT_PATH="${ENDPOINT_PATH:-/api/v1/admin/dashboard/metrics}"

echo "[1/4] Checking deployment image"
current_image="$(kubectl get deployment "${DEPLOYMENT_NAME}" -n "${NAMESPACE}" -o jsonpath='{.spec.template.spec.containers[0].image}')"
echo "Current image: ${current_image}"

echo "[2/4] Checking Argo CD application sync state"
argo_sync="$(kubectl get app "${ARGO_APP_NAME}" -n "${ARGO_NAMESPACE}" -o jsonpath='{.status.sync.status}')"
argo_health="$(kubectl get app "${ARGO_APP_NAME}" -n "${ARGO_NAMESPACE}" -o jsonpath='{.status.health.status}')"
echo "Argo CD app: ${ARGO_APP_NAME}"
echo "Sync status: ${argo_sync}"
echo "Health status: ${argo_health}"

echo "[3/4] Checking rollout status"
kubectl rollout status deployment/"${DEPLOYMENT_NAME}" -n "${NAMESPACE}" --timeout=120s

echo "[4/4] Verifying public endpoint"
curl -i "${SERVICE_URL}${ENDPOINT_PATH}"
