Quick deploy instructions

1. Commit and push the `backend` repository to GitHub (main branch).

2. The workflow `.github/workflows/docker-image.yml` builds and pushes images to GHCR under `ghcr.io/healthcare-monitoring-system/backend` using the repository `GITHUB_TOKEN`.

3. Ensure your GitHub organization/registry permissions allow `packages: write` for the workflow actor. If you use a different GHCR namespace, update the workflow `images` value.

4. After the image is pushed, deploy to the same Kubernetes cluster used by `d2-data-intelligence`:

   - Add this `backend` repo to ArgoCD (or create an Application pointing to `git@github.com:Healthcare-Monitoring-System/backend.git` path `infra/k8s/base`).

   - Alternatively, manually apply the manifests from the local repo:

```bash
kubectl apply -f infra/k8s/base/kustomization.yaml -n d2
# or
kubectl apply -f infra/k8s/base/backend-deployment.yaml -n d2
kubectl apply -f infra/k8s/base/backend-service.yaml -n d2
```

5. The deployment uses image `ghcr.io/healthcare-monitoring-system/backend:latest`. If you want a pinned tag, change the image tag and update ArgoCD or redeploy.

6. Notes:
   - The container expects configuration via `d2-config` ConfigMap and `d2-secrets` Secret (shared with d2-data-intelligence). Create or adapt these if needed.
   - Health endpoint: `/health` on port `8000`.
