import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { bindingStore, inviteURL, issueStore } from './pairing.mjs';
import { makePortal } from './portal.mjs';

const guildId = '12345678901234567', ownerId = '23456789012345678';
const channelId = '34567890123456789', clientId = '45678901234567890';
const origin = 'https://bridge.example';
const row = { guildId, ownerId, channelId, dotUrl: 'https://chatgpt.com/c/test' };
test('invite stays on Discord and requests only three voice permissions', () => {
  const url = new URL(inviteURL(clientId, guildId));
  assert.equal(url.origin, 'https://discord.com');
  assert.equal(url.searchParams.get('guild_id'), guildId);
  assert.equal(Number(url.searchParams.get('permissions')), 1024 + 1048576 + 2097152);
  assert.equal(url.searchParams.has('client_secret'), false);
});
test('setup tickets are single-use and time-limited', () => {
  let time = 0;
  const store = issueStore(() => time);
  const a = store.add(row, 10), b = store.add(row, 20);
  assert.deepEqual(store.take(a), row);
  assert.equal(store.take(a), undefined);
  time = 20;
  assert.equal(store.take(b), undefined);
});
test('binding is private and restricted to a selected owner, server and ChatGPT', () => {
  const path = mkdtempSync(join(tmpdir(), 'dot-test-'));
  try {
    const file = join(path, 'binding.json');
    const store = bindingStore(file, ownerId, guildId);
    assert.deepEqual(store.write(row), row);
    assert.deepEqual(store.read(), row);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.throws(() => store.write({ ...row, ownerId: clientId }));
    assert.throws(() => store.write({ ...row, dotUrl: 'https://chatgpt.com.other.test/c/test' }));
    assert.throws(() => store.write({ ...row, dotUrl: 'https://chatgpt.com/' }));
  } finally { rmSync(path, { recursive: true, force: true }); }
});
test('HTTP setup binds only the requesting Discord account and private channel, once', async t => {
  const written = [];
  let active = true;
  const portal = makePortal({ publicOrigin: origin, clientId, clientSecret: 'fake',
    guildId, ownerId }, {
    save: data => written.push(data),
    inspect: () => active ? [{ id: channelId, name: '<private>' }] : [],
    identify: ({ code }) => code === 'approved' ? ownerId : clientId
  });
  assert.throws(() => portal.issue({ guildId, ownerId: clientId }));
  portal.server.listen(0, '127.0.0.1');
  await once(portal.server, 'listening');
  t.after(() => portal.server.close());
  const base = 'http://127.0.0.1:' + portal.server.address().port;
  const request = (path, opts={}) => fetch(base+path,{redirect:'manual',...opts});
  const post = (path, fields, cookies='', requestOrigin=origin) => request(path, {
    method:'POST', headers: { Origin: requestOrigin, Cookie:cookies,
      'Content-Type':'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields)
  });
  const first = new URL(portal.issue({ guildId, ownerId })).hash.slice(1);
  assert.equal((await post('/setup/start',{ticket:first}, '', 'https://unrelated.example')).status,403);
  const begin = await post('/setup/start',{ticket:first});
  assert.equal(begin.status,303);
  assert.equal((await post('/setup/start',{ticket:first})).status,403);
  const csrf = new URL(begin.headers.get('location')).searchParams.get('state');
  const oauthCookie = begin.headers.get('set-cookie').split(';')[0];
  assert.ok(begin.headers.get('set-cookie').includes('Secure; HttpOnly; SameSite=Lax'));
  assert.equal((await request('/discord/callback?state='+csrf+'&code=approved')).status,403);
  assert.equal((await request('/discord/callback?state='+csrf+'&code=wrong',{headers:{cookie:oauthCookie}})).status,403);
  assert.equal((await request('/discord/callback?state='+csrf+'&code=approved',{headers:{cookie:oauthCookie}})).status,403);

  const next = await post('/setup/start',{ticket:new URL(portal.issue({ guildId, ownerId })).hash.slice(1)});
  const nextState = new URL(next.headers.get('location')).searchParams.get('state');
  const login = await request('/discord/callback?state='+nextState+'&code=approved',
    {headers:{cookie:next.headers.get('set-cookie').split(';')[0]}});
  assert.equal(login.status,303);
  const session = login.headers.getSetCookie().find(s => s.startsWith('__Host-dot-pair')).split(';')[0];
  const screen = await request('/pair',{headers:{cookie:session}});
  assert.equal(screen.status,200);
  assert.ok((await screen.text()).includes('&lt;private&gt;'));
  const form = { channel:channelId, dot:row.dotUrl };
  assert.equal((await post('/pair',{...form,channel:clientId},session)).status,403);
  active = false;
  assert.equal((await post('/pair',form,session)).status,403);
  active = true;
  assert.equal((await post('/pair',form,session)).status,200);
  assert.equal((await post('/pair',form,session)).status,403);
  assert.deepEqual(written,[row]);
});
