Quick deploy instructions

1. Commit and push the `backend` repository to GitHub (main branch).

2. The workflow `.github/workflows/docker-image.yml` builds and pushes images to GHCR under `ghcr.io/healthcare-monitoring-system/backend` using the repository `GITHUB_TOKEN`.

   - On each push to `main`, the workflow pins `infra/k8s/base/backend-deployment.yaml` to an immutable `sha-...` image tag and commits the change as `chore: deploy backend image sha-...`.
   - This is the manifest Argo CD tracks for the `backend` application.

3. Ensure your GitHub organization/registry permissions allow `packages: write` for the workflow actor. If you use a different GHCR namespace, update the workflow `images` value.

4. After the image is pushed, deploy to the same Kubernetes cluster used by `d2-data-intelligence`:

   - Add this `backend` repo to Argo CD as application name `backend` (or create an Application pointing to `git@github.com:Healthcare-Monitoring-System/backend.git` path `infra/k8s/base`).

   - Alternatively, manually apply the manifests from the local repo:

```bash
kubectl apply -k infra/k8s/base -n d2
# or
kubectl apply -f infra/k8s/base/backend-deployment.yaml -n d2
kubectl apply -f infra/k8s/base/backend-service.yaml -n d2
```

   - Argo CD runs `backend-migrate` as a `PreSync` hook before the backend Deployment. This applies only backend-owned schema migrations from `postgres/deploy-migrations/` and records them in `schema_migrations` by `filename`.
   - The migration Job uses `d2-secrets.BACKEND_DATABASE_URL`. Demo/test seed SQL is not part of deployment.

5. The deployment uses a pinned immutable tag such as `ghcr.io/healthcare-monitoring-system/backend:sha-6303bb98f97269c31053a22bccec775ec25ece1d` in `infra/k8s/base/backend-deployment.yaml`.

## Argo CD and Image Checks

```bash
# Check the current image in the deployment
kubectl get deployment backend-api -n d2 -o jsonpath='{.spec.template.spec.containers[0].image}'; echo

# Refresh the Argo CD application
kubectl annotate app backend -n argocd argocd.argoproj.io/refresh=hard --overwrite

# Sync the Argo CD application
argocd app sync backend

# Check Argo CD sync and health
kubectl get app backend -n argocd
```

## Endpoint Verification

```bash
curl -i https://api.medipulse.life/api/v1/admin/dashboard/metrics
```

## Database Migration Verification

```bash
kubectl exec -n d2 d2-postgres-0 -- psql -U d2 -d d2_vitals -c "\d users"
kubectl exec -n d2 d2-postgres-0 -- psql -U d2 -d d2_vitals -c "select * from schema_migrations order by applied_at desc;"
```

## Scripted Verification

```bash
chmod +x scripts/verify-backend-deploy.sh
./scripts/verify-backend-deploy.sh
```

6. Notes:
   - The container expects configuration via `d2-config` ConfigMap and `d2-secrets` Secret (shared with d2-data-intelligence). Create or adapt these if needed.
   - Health endpoint: `/health` on port `8000`.
