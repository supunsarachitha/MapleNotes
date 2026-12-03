# Reverse proxy and HTTPS

Maple Notes needs HTTPS on every device but the server itself: here is how to put it behind Caddy or Nginx Proxy Manager.

- [Caddy](#caddy)
- [Nginx Proxy Manager](#nginx-proxy-manager)

Browsers only allow the encryption Maple Notes does in the page on HTTPS or `localhost`. Without a domain name, use
the [HTTPS stack for Portainer](install.md#portainer), which serves it by IP address.

## Caddy

Run Maple Notes behind a TLS-terminating reverse proxy. Here is a complete setup with [Caddy](https://caddyserver.com),
which gets and renews certificates automatically. Point your domain's DNS at the server and open ports 80 and 443.

`docker-compose.yml` (replaces the one in [Installing](install.md#docker-compose-recommended); Maple Notes is then reachable only through Caddy):

```yaml
services:
  maple-notes:
    build: .
    image: maple-notes:latest
    container_name: maple-notes
    restart: unless-stopped
    expose:
      - "8080"
    environment:
      MAPLE_MASTER_KEY: ${MAPLE_MASTER_KEY:?Set MAPLE_MASTER_KEY in .env (generate one with openssl rand -base64 32)}
      MAPLE_ALLOW_REGISTRATION: ${MAPLE_ALLOW_REGISTRATION:-false}
      MAPLE_MAX_UPLOAD_MB: ${MAPLE_MAX_UPLOAD_MB:-25}
      MAPLE_DEFAULT_ENCRYPTION: ${MAPLE_DEFAULT_ENCRYPTION:-true}
      MAPLE_LINK_PREVIEWS: ${MAPLE_LINK_PREVIEWS:-true}
      # Trust forwarded headers from Caddy (Docker's default private networks), so Maple Notes sees real client
      # addresses (for rate limiting) and HTTPS (for secure cookies and HSTS).
      MAPLE_TRUSTED_PROXIES: ${MAPLE_TRUSTED_PROXIES:-172.16.0.0/12}
    volumes:
      - maple-data:/app/data
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true

  caddy:
    image: caddy:2
    container_name: maple-caddy
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
    depends_on:
      - maple-notes

volumes:
  maple-data:
  caddy-data:
  caddy-config:
```

`Caddyfile`, next to it (use your own domain):

```caddyfile
notes.example.com {
    reverse_proxy maple-notes:8080
}
```

Then `docker compose up -d --build` and open `https://notes.example.com`. With another proxy, forward to port 8080
and set `MAPLE_TRUSTED_PROXIES` to the proxy's address or network, so Maple Notes trusts its `X-Forwarded-*` headers.

## Nginx Proxy Manager

**Behind Nginx Proxy Manager, with a domain name.** Maple Notes joins NPM's Docker network without publishing a port,
and trusts forwarded headers only from that network, so no other client can pick its own address for the rate limits.
Add the `NPM_NETWORK` and `MAPLE_TRUSTED_PROXIES` environment variables under Portainer's editor, deploy this stack,
then add a Proxy Host in NPM as described at the top of the stack (forward to `maple-notes`, port 8080), and paste
[`deploy/nginx-proxy-manager.conf`](../deploy/nginx-proxy-manager.conf) on its **Advanced** tab. Without that
configuration nginx refuses attachments over 1 MB.

<details>
<summary>The NPM stack (<code>deploy/portainer-stack-npm.yml</code>)</summary>

```yaml
# Maple Notes behind Nginx Proxy Manager (NPM) with a domain name: a stack to paste into Portainer
# (Stacks > Add stack > Web editor).
#
# Maple Notes joins NPM's Docker network and publishes no port, so only containers on that network can reach it, and it
# trusts forwarded headers only from that network. Before deploying, add two environment variables under the editor:
#   NPM_NETWORK:           the name of NPM's network (Portainer > Networks; often npm_default)
#   MAPLE_TRUSTED_PROXIES: that network's IPv4 subnet, shown on its page (e.g. 172.19.0.0/16), or printed by
#                          docker network inspect npm_default --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'
# If NPM runs on another machine, publish a port instead (ports: - "8088:8080", without the networks lines) and set
# MAPLE_TRUSTED_PROXIES to NPM's own IP address only, so no other client can send its own forwarded headers.
#
# Then, in Nginx Proxy Manager, add a Proxy Host:
#   Details:  Domain Names: your domain (e.g. notes.example.com) | Scheme: http
#             Forward Hostname / IP: maple-notes | Forward Port: 8080
#             Cache Assets: off | Block Common Exploits: off | Websockets Support: off
#   SSL:      Request a new SSL certificate (Let's Encrypt) | Force SSL: on | HTTP/2 Support: on
#   Advanced: paste the "Custom Nginx Configuration" from deploy/nginx-proxy-manager.conf (uploads above nginx's 1 MB
#             default, streamed uploads, exports and videos)
# Open https://<your domain> and create the first account; it becomes the administrator.
#
# BACK UP THE MASTER KEY right after the first start (it encrypts everything; without it the data is lost):
#   docker run --rm -v maple-notes-key:/key:ro alpine cat /key/master.key
# Keep that copy somewhere else (a password manager), not with backups of maple-notes-data.

services:
  maple-notes-key:
    image: alpine:3
    restart: "no"
    command:
      - sh
      - -c
      - test -s /key/master.key || (umask 022 && head -c 32 /dev/urandom | base64 > /key/master.key.new && mv /key/master.key.new /key/master.key)
    volumes:
      - maple-notes-key:/key

  maple-notes:
    image: ghcr.io/supunsarachitha/maplenotes:latest
    pull_policy: always # fetch the newest image on every deploy (Portainer: "Update the stack" with re-pull)
    container_name: maple-notes
    restart: unless-stopped
    depends_on:
      maple-notes-key:
        condition: service_completed_successfully
    expose:
      - "8080" # reachable only from NPM's network
    environment:
      MAPLE_MASTER_KEY_FILE: /run/maple-key/master.key
      MAPLE_ALLOW_REGISTRATION: "false"
      MAPLE_MAX_UPLOAD_MB: "25"
      MAPLE_DEFAULT_ENCRYPTION: "true"
      MAPLE_LINK_PREVIEWS: "true"
      # Trust Nginx Proxy Manager's forwarded headers, so Maple Notes sees HTTPS (secure cookies) and real client
      # addresses (rate limiting). Only NPM's network: a wider range would let other clients set their own address.
      MAPLE_TRUSTED_PROXIES: ${MAPLE_TRUSTED_PROXIES:?Set MAPLE_TRUSTED_PROXIES to the subnet of NPM's network}
    volumes:
      - maple-notes-data:/app/data
      - maple-notes-key:/run/maple-key:ro
    read_only: true
    tmpfs:
      - /tmp
    cap_drop:
      - ALL
    security_opt:
      - no-new-privileges:true
    networks:
      - npm

networks:
  npm:
    external: true
    name: ${NPM_NETWORK:?Set NPM_NETWORK to the name of Nginx Proxy Manager's Docker network}

volumes:
  maple-notes-data:
    name: maple-notes-data
  maple-notes-key:
    name: maple-notes-key
```

</details>

<details>
<summary>The Proxy Host's Custom Nginx Configuration (<code>deploy/nginx-proxy-manager.conf</code>)</summary>

```nginx
# Maple Notes: "Custom Nginx Configuration" for its Proxy Host in Nginx Proxy Manager (Advanced tab).
# NPM already forwards the Host, X-Forwarded-For and X-Forwarded-Proto headers that Maple Notes needs. Maple Notes
# trusts them only from MAPLE_TRUSTED_PROXIES, so set that to NPM's network or address, never a wide range.

# Attachments up to MAPLE_MAX_UPLOAD_MB (25 MB by default) plus a little overhead; nginx allows only 1 MB by default.
# Raise this together with MAPLE_MAX_UPLOAD_MB.
client_max_body_size 30m;

# Stream uploads to Maple Notes and exports and videos to the browser, instead of buffering them in nginx.
proxy_request_buffering off;
proxy_buffering off;

# Large exports can take a while.
proxy_read_timeout 300s;
proxy_send_timeout 300s;
```

The same lines work in a plain nginx `server` block, next to `proxy_pass` and the usual `Host`, `X-Forwarded-For`
and `X-Forwarded-Proto` headers.

</details>

---

[← Back to the README](../README.md#documentation)
