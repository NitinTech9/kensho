'use strict';
// A tiny order desk for trying Kensho. No dependencies: node server.js
// Sign in as manager@example.com or clerk@example.com, password "demo".
const http = require('http');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3100;
const users = { 'manager@example.com': 'manager', 'clerk@example.com': 'clerk' };
const sessions = new Map();
const orders = new Map([
  [1, { id: 1, item: 'Desk lamp', status: 'paid' }],
  [2, { id: 2, item: 'Office chair', status: 'shipped' }],
  [3, { id: 3, item: 'Notebook', status: 'delivered' }],
]);
let nextId = 4;
const STATUSES = ['paid', 'shipped', 'delivered'];

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
const html = (res, title, body) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><html lang="en"><title>${title}</title><body><h1>${title}</h1>${body}</body></html>`);
};
const readBody = (req) =>
  new Promise((done) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      try {
        done(JSON.parse(raw || '{}'));
      } catch {
        done(null);
      }
    });
  });

const LOGIN = `<form><label>Email <input name="email" type="email"></label>
<label>Password <input name="password" type="password"></label><button>Sign in</button></form><p role="alert"></p>
<script>document.querySelector('form').onsubmit = async (e) => { e.preventDefault();
const r = await fetch('/api/session', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
if (r.ok) location.href = '/orders'; else document.querySelector('[role=alert]').textContent = (await r.json()).error; };</script>`;

const ORDERS = (role) => `<button id="out">Sign out</button><p role="status"></p><table><thead><tr><th>Order</th><th>Item</th><th>Status</th><th>Action</th></tr></thead><tbody></tbody></table>
<script>const say = (t) => { document.querySelector('[role=status]').textContent = t; };
const load = async () => { const list = await (await fetch('/api/orders')).json(); const body = document.querySelector('tbody'); body.replaceChildren();
for (const o of list) { const tr = body.insertRow(); for (const v of [o.id, o.item, o.status]) tr.insertCell().textContent = v; const cell = tr.insertCell();
if (${role === 'manager'} && o.status !== 'cancelled') { const b = document.createElement('button'); b.textContent = 'Cancel order'; cell.append(b);
b.onclick = async () => { const r = await fetch('/api/orders/' + o.id + '/cancel', { method: 'POST' }); const d = await r.json(); await load(); say(r.ok ? 'Order cancelled' : d.error); }; } } };
document.querySelector('#out').onclick = async () => { await fetch('/api/session', { method: 'DELETE' }); location.href = '/login'; }; load();</script>`;

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const sid = /(?:^|; )sid=(\w+)/.exec(req.headers.cookie || '');
    const role = sid && sessions.get(sid[1]);
    const at = `${req.method} ${url.pathname}`;

    if (at === 'GET /login') return html(res, 'Sign in', LOGIN);
    if (at === 'POST /api/session') {
      const b = await readBody(req);
      if (!b || !users[b.email] || b.password !== 'demo') return json(res, 401, { error: 'Email or password is wrong' });
      const id = crypto.randomBytes(12).toString('hex');
      sessions.set(id, users[b.email]);
      return json(res, 200, { role: users[b.email] }, { 'set-cookie': `sid=${id}; Path=/; HttpOnly` });
    }
    if (url.pathname.startsWith('/api/') && !role) return json(res, 401, { error: 'Sign in first' });
    if (!role) {
      res.writeHead(302, { location: '/login' });
      return res.end();
    }
    if (at === 'DELETE /api/session') {
      sessions.delete(sid[1]);
      return json(res, 200, {});
    }
    if (at === 'GET /' || at === 'GET /orders') return html(res, 'Orders', ORDERS(role));
    if (at === 'GET /api/orders') return json(res, 200, [...orders.values()]);
    if (at === 'POST /api/orders') {
      const b = await readBody(req);
      if (!b || !b.item) return json(res, 400, { error: 'item is required' });
      if (b.status && !STATUSES.includes(b.status)) return json(res, 400, { error: 'status is not valid' });
      const order = { id: nextId++, item: String(b.item), status: b.status || 'paid' };
      orders.set(order.id, order);
      return json(res, 201, order);
    }
    const one = /^\/api\/orders\/(\d+)(\/cancel)?$/.exec(url.pathname);
    if (one) {
      const order = orders.get(Number(one[1]));
      if (!order) return json(res, 404, { error: 'Order not found' });
      if (req.method === 'GET' && !one[2]) return json(res, 200, order);
      if (req.method === 'POST' && one[2]) {
        if (role !== 'manager') return json(res, 403, { error: 'Only a manager can cancel an order' });
        if (order.status === 'cancelled') return json(res, 409, { error: 'This order is already cancelled' });
        if (order.status === 'delivered') return json(res, 409, { error: 'This order has already shipped' });
        order.status = 'cancelled';
        return json(res, 200, order);
      }
    }
    return json(res, 404, { error: 'Not found' });
  })
  .listen(PORT, () => console.log(`Order desk on http://localhost:${PORT}`));
