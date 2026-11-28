# service-toggle

Tiny authenticated HTTP service that starts/stops an **allow-list** of Docker
containers by talking to the Docker socket. Used by the homelab dashboards
(Glance / Dashy) to provide on-demand "start the finance stack" buttons.

It never accepts an arbitrary container name: only the ones listed in
`ALLOWED_CONTAINERS` can be acted on.

## Endpoints

All endpoints except `/health` require **HTTP Basic auth**
(`TOGGLE_USER` / `TOGGLE_PASSWORD`).

| Method | Path                 | Description                        |
| ------ | -------------------- | ---------------------------------- |
| GET    | `/health`            | Liveness check (no auth)           |
| GET    | `/ui` or `/`         | Button UI (start/stop/restart)     |
| GET    | `/status/<name>`     | Return `running` / `exited` / ...  |
| POST   | `/start/<name>`      | Start an allowed container         |
| POST   | `/stop/<name>`       | Stop an allowed container          |
| POST   | `/restart/<name>`    | Restart an allowed container       |

`/ui` renders one row per allowed container with Start / Stop / Restart buttons
and live state. Point a dashboard item at `https://toggle.<domain>/ui` and the
browser's basic-auth prompt (once per session) handles the rest.

Responses are JSON, e.g. `{"name":"metabase-app","action":"start","state":"running"}`.

## Configuration (env)

| Variable             | Required | Description                                                |
| -------------------- | -------- | ---------------------------------------------------------- |
| `ALLOWED_CONTAINERS` | yes      | Comma-separated allow-list, e.g. `actual-budget,metabase-app,nocodb` |
| `TOGGLE_USER`        | yes      | Basic-auth username                                        |
| `TOGGLE_PASSWORD`    | yes      | Basic-auth password                                        |
| `PORT`               | no       | Listen port (default `8080`)                               |
| `DOCKER_SOCKET`      | no       | Docker socket path (default `/var/run/docker.sock`)        |

## Build

Published to GHCR as `ghcr.io/lefterisalex/homelabs/service-toggle` by the
`build` GitHub Action on push to `main`.
