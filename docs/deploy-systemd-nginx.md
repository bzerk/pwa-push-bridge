# Deploy With systemd And nginx

This is a reference deployment. Adapt ports and hostnames to your topology.

## Install

```sh
cd /opt/pwa-push-bridge
npm ci --omit=dev
sudo install -d -m 0700 -o pushbridge -g pushbridge /var/lib/pwa-push-bridge
sudo install -d -m 0700 /etc/pwa-push-bridge
sudo install -m 0600 .env /etc/pwa-push-bridge/env
sudo install -m 0644 systemd/pwa-push-bridge.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pwa-push-bridge.service
```

## nginx

```nginx
server {
    listen 443 ssl http2;
    server_name push.example.com;

    location / {
        proxy_pass http://127.0.0.1:18090;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        client_max_body_size 1m;
    }
}
```

The service itself does bearer-token checks and basic rate limiting. The proxy still owns TLS, additional rate limiting, and public exposure policy.
