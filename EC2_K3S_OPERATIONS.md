# EC2 k3s Operations

Use this guide to manage the `backend` service on the AWS EC2 k3s server.

## Cluster Basics

Run commands from your laptop through the SSH alias:

```bash
ssh ec2
```

Shared values:

```text
EC2 public IP: 52.77.254.88
Kubernetes namespace: d2
Argo CD namespace: argocd
Argo CD app: backend
Deployment: backend-api
Service: backend-api
```

On the EC2 host, use `sudo kubectl` unless you have copied the kubeconfig for your user.

## Add Developer SSH Access

Do not send anyone your `.pem` private key. The safer workflow is to create a separate Linux user for each developer and add only their public SSH key.

Ask the developer to run this on their laptop:

```bash
ssh-keygen -t ed25519 -C "developer-name"
cat ~/.ssh/id_ed25519.pub
```

They should send only the public key output. It will look like:

```text
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIxxxxxxxx developer-name
```

On the EC2 server, create their user. Replace `devjohn` with the real username:

```bash
ssh ec2

DEV_USER=devjohn
sudo adduser "$DEV_USER"
```

Grant sudo only if the developer must administer Kubernetes, services, secrets, or system packages:

```bash
sudo usermod -aG sudo "$DEV_USER"
```

Add their public SSH key:

```bash
DEV_USER=devjohn
DEV_PUBLIC_KEY='PASTE_DEVELOPER_PUBLIC_KEY_HERE'

sudo mkdir -p "/home/$DEV_USER/.ssh"
echo "$DEV_PUBLIC_KEY" | sudo tee -a "/home/$DEV_USER/.ssh/authorized_keys"
sudo chown -R "$DEV_USER:$DEV_USER" "/home/$DEV_USER/.ssh"
sudo chmod 700 "/home/$DEV_USER/.ssh"
sudo chmod 600 "/home/$DEV_USER/.ssh/authorized_keys"
```

If they need Docker access:

```bash
sudo usermod -aG docker "$DEV_USER"
```

They need to log out and log back in after being added to a group.

The developer connects with:

```bash
ssh devjohn@52.77.254.88
```

Or they can add this to their own `~/.ssh/config`:

```sshconfig
Host medicare
    HostName 52.77.254.88
    User devjohn
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
```

Then connect with:

```bash
ssh medicare
```

## Check Status

```bash
ssh ec2 "sudo kubectl get applications -n argocd"
ssh ec2 "sudo kubectl get pods -n d2 -o wide"
ssh ec2 "sudo kubectl get svc -n d2"
ssh ec2 "sudo kubectl get pvc -n d2"
```

Check only backend resources:

```bash
ssh ec2 "sudo kubectl get app backend -n argocd"
ssh ec2 "sudo kubectl get deploy,svc,pod -n d2 -l app=backend-api"
```

## Logs

Follow backend API logs:

```bash
ssh ec2 "sudo kubectl logs -n d2 deploy/backend-api -f --tail=100"
```

Show the previous crashed container logs, if a pod restarted:

```bash
ssh ec2 "sudo kubectl logs -n d2 deploy/backend-api --previous --tail=100"
```

Describe the pod when it is stuck in `Pending`, `CrashLoopBackOff`, or not ready:

```bash
ssh ec2 "sudo kubectl describe pod -n d2 -l app=backend-api"
ssh ec2 "sudo kubectl get events -n d2 --sort-by=.lastTimestamp | tail -80"
```

## Restart Or Sync

Restart the backend pod:

```bash
ssh ec2 "sudo kubectl rollout restart deployment/backend-api -n d2"
ssh ec2 "sudo kubectl rollout status deployment/backend-api -n d2 --timeout=300s"
```

Ask Argo CD to refresh and reconcile the backend app. The app has automated sync enabled.

```bash
ssh ec2 "sudo kubectl annotate app backend -n argocd argocd.argoproj.io/refresh=hard --overwrite"
ssh ec2 "sudo kubectl get app backend -n argocd"
```

## Health Check

Run an internal cluster health check:

```bash
ssh ec2 'sudo kubectl run backend-health-check --rm -i --restart=Never --image=curlimages/curl:8.17.0 -- curl -fsS http://backend-api.d2.svc.cluster.local:8000/health'
```

Port-forward the backend API to your laptop:

```bash
ssh -L 18001:127.0.0.1:18001 ec2 "sudo kubectl -n d2 port-forward svc/backend-api 18001:8000 --address 127.0.0.1"
```

Then open:

```text
http://127.0.0.1:18001/health
```

Press `Ctrl+C` to close the tunnel.

## Database Port Forwarding

Use these tunnels for database tools such as DBeaver, TablePlus, psql, or the InfluxDB UI. Keep the terminal running while you work.

PostgreSQL:

```bash
ssh -L 15432:127.0.0.1:15432 ec2 "sudo kubectl -n d2 port-forward svc/d2-postgres 15432:5432 --address 127.0.0.1"
```

PostgreSQL connection settings:

```text
Host: 127.0.0.1
Port: 15432
Database: d2_vitals
Username: value of DB_USER from d2-secrets
Password: value of DB_PASSWORD from d2-secrets
```

Read the database credentials:

```bash
ssh ec2 "sudo kubectl -n d2 get secret d2-secrets -o jsonpath='{.data.DB_USER}' | base64 -d; echo"
ssh ec2 "sudo kubectl -n d2 get secret d2-secrets -o jsonpath='{.data.DB_NAME}' | base64 -d; echo"
ssh ec2 "sudo kubectl -n d2 get secret d2-secrets -o jsonpath='{.data.DB_PASSWORD}' | base64 -d; echo"
```

InfluxDB:

```bash
ssh -L 18086:127.0.0.1:18086 ec2 "sudo kubectl -n d2 port-forward svc/d2-influxdb 18086:8086 --address 127.0.0.1"
```

Then open:

```text
http://127.0.0.1:18086
```

Read the InfluxDB credentials:

```bash
ssh ec2 "sudo kubectl -n d2 get secret d2-secrets -o jsonpath='{.data.INFLUX_ADMIN_USER}' | base64 -d; echo"
ssh ec2 "sudo kubectl -n d2 get secret d2-secrets -o jsonpath='{.data.INFLUX_ADMIN_PASSWORD}' | base64 -d; echo"
ssh ec2 "sudo kubectl -n d2 get secret d2-secrets -o jsonpath='{.data.INFLUX_TOKEN}' | base64 -d; echo"
```

InfluxDB defaults from the Kubernetes config:

```text
Org: d2
Bucket: vitals
```

## Useful Debug Commands

```bash
ssh ec2 "sudo kubectl top pods -n d2"
ssh ec2 "sudo kubectl top node"
ssh ec2 "sudo kubectl describe app backend -n argocd"
ssh ec2 "sudo kubectl get deploy/backend-api -n d2 -o yaml"
```
