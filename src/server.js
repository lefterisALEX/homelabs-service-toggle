const http = require('http');
const net = require('net');

const PORT = parseInt(process.env.PORT || '8080', 10);
const SOCKET_PATH = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
const USER = process.env.TOGGLE_USER || '';
const PASS = process.env.TOGGLE_PASSWORD || '';
const ALLOW = (process.env.ALLOWED_CONTAINERS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (ALLOW.length === 0) {
  console.error('ALLOWED_CONTAINERS is empty; refusing to start');
  process.exit(1);
}
if (!USER || !PASS) {
  console.error('TOGGLE_USER / TOGGLE_PASSWORD must be set; refusing to start');
  process.exit(1);
}

function checkAuth(req) {
  const header = req.headers['authorization'] || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const idx = decoded.indexOf(':');
  if (idx < 0) return false;
  const u = decoded.slice(0, idx);
  const p = decoded.slice(idx + 1);
  return u === USER && p === PASS;
}

function dockerRequest(method, path) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath: SOCKET_PATH, path, method, headers: { Host: 'localhost' } },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, body }));
      },
    );
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('docker request timeout')));
    req.end();
  });
}

async function containerState(name) {
  const res = await dockerRequest('GET', `/containers/${name}/json`);
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`inspect failed: ${res.status}`);
  return JSON.parse(res.body).State;
}

function uiPage() {
  const rows = ALLOW.map(
    (name) => `
      <div class="row" data-name="${name}">
        <span class="name">${name}</span>
        <span class="state" id="state-${name}">…</span>
        <button onclick="act('start','${name}')">Start</button>
        <button onclick="act('stop','${name}')">Stop</button>
        <button onclick="act('restart','${name}')" class="ghost">Restart</button>
      </div>`,
  ).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Service toggle</title>
<style>
  :root { color-scheme: dark; }
  body { font-family: system-ui, sans-serif; background:#151519; color:#e6e6e6; margin:0; padding:1.5rem; }
  h1 { font-size:1.1rem; font-weight:600; margin:0 0 1rem; }
  .row { display:flex; align-items:center; gap:.75rem; padding:.6rem .8rem; background:#1e1e24; border-radius:.5rem; margin-bottom:.5rem; }
  .name { flex:1; font-weight:500; }
  .state { font-variant-numeric:tabular-nums; color:#9aa; min-width:5.5rem; text-align:right; font-size:.85rem; }
  .state.running { color:#6ee7a8; }
  .state.exited, .state.absent { color:#f88; }
  button { background:#3b82f6; color:#fff; border:0; padding:.4rem .8rem; border-radius:.4rem; cursor:pointer; font-size:.85rem; }
  button:hover { filter:brightness(1.1); }
  button.ghost { background:#333; }
</style>
</head>
<body>
  <h1>Service toggle</h1>
  ${rows}
<script>
  async function refresh(name) {
    try {
      const r = await fetch('/status/' + name);
      const j = await r.json();
      const el = document.getElementById('state-' + name);
      el.textContent = j.state || 'unknown';
      el.className = 'state ' + (j.state || '');
    } catch (e) { /* ignore */ }
  }
  async function act(action, name) {
    const el = document.getElementById('state-' + name);
    el.textContent = 'working…';
    await fetch('/' + action + '/' + name, { method: 'POST' });
    setTimeout(() => refresh(name), 1500);
  }
  ${ALLOW.map((n) => `refresh('${n}');`).join('\n  ')}
</script>
</body>
</html>`;
}

function send(res, status, obj) {
  const body = typeof obj === 'string' ? obj : JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/health') {
    return send(res, 200, { ok: true });
  }

  if (!checkAuth(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="toggle"' });
    return res.end('Unauthorized');
  }

  if (url.pathname === '/' || url.pathname === '/ui') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(uiPage());
  }

  const match = url.pathname.match(/^\/(start|stop|restart|status)\/([A-Za-z0-9][A-Za-z0-9_.-]*)$/);
  if (!match) {
    return send(res, 404, { error: 'not found' });
  }

  const [, action, name] = match;
  if (!ALLOW.includes(name)) {
    return send(res, 403, { error: `container '${name}' is not allowed` });
  }

  try {
    if (action === 'status') {
      const state = await containerState(name);
      return send(res, 200, { name, state: state ? state.Status : 'absent' });
    }

    const verb = action;
    const result = await dockerRequest('POST', `/containers/${name}/${verb}`);
    if (result.status >= 400 && result.status !== 304) {
      return send(res, 502, { error: `docker ${verb} failed`, detail: result.body });
    }
    const state = await containerState(name);
    return send(res, 200, { name, action, state: state ? state.Status : 'unknown' });
  } catch (err) {
    return send(res, 500, { error: String(err.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`service-toggle listening on :${PORT}, allowing: ${ALLOW.join(', ')}`);
});
