import { createServer } from 'node:http';
import { issueStore, inviteURL, snowflake } from './pairing.mjs';

const discord = 'https://discord.com';
const oauthCookie = '__Host-dot-oauth';
const sessionCookie = '__Host-dot-pair';
const htmlEscape = x => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const valueOf = (req, name) => (req.headers.cookie ?? '').split(';')
  .map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1);
const cookie = (k, v, age = 300) => `${k}=${v}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/style.css"><main><p class="eyebrow">DOT DISCORD BRIDGE</p><h1>${title}</h1>${body}</main></html>`;
function send(res, status, body, type = 'text/html; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type }); res.end(body);
}
function redirect(res, to, cookies) {
  res.writeHead(303, { Location: to, ...(cookies ? { 'Set-Cookie': cookies } : {}) }); res.end();
}
async function form(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') throw Error('Unsupported request.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > 4096) throw Error('Request too large.');
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString());
}

export async function discordUser({ code, callback, clientId, clientSecret, fetchImpl = fetch }) {
  const exchange = await fetchImpl(discord + '/api/oauth2/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret,
      grant_type: 'authorization_code', code, redirect_uri: callback })
  });
  if (!exchange.ok) throw Error('Discord login failed.');
  const tokens = await exchange.json();
  if (typeof tokens.access_token !== 'string') throw Error('Discord login failed.');
  const result = await fetchImpl(discord + '/api/v10/users/@me', {
    redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + tokens.access_token }
  });
  if (!result.ok) throw Error('Discord account unavailable.');
  return (await result.json()).id;
}

export function makePortal(config, { save, inspect, identify = discordUser, now = Date.now }) {
  const origin = new URL(config.publicOrigin);
  if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/' ||
      !snowflake.test(config.clientId) || !config.clientSecret) throw Error('Set the HTTPS portal origin and Discord OAuth app settings.');
  const callback = origin.origin + '/discord/callback';
  const links = issueStore(now), pending = issueStore(now), sessions = issueStore(now);
  const server = createServer({ headersTimeout: 8000, requestTimeout: 12000, maxHeaderSize: 8192 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin.origin || (req.method === 'POST' && req.headers.origin !== origin.origin)) {
        return send(res, 403, page('Request blocked', '<p>Open a fresh setup link in Discord.</p>'));
      }
      if (req.method === 'GET' && url.pathname === '/style.css') return send(res, 200,
        'body{background:#12131c;color:#f5f4fb;font:1rem system-ui;margin:0;padding:24px}main{max-width:36rem;margin:10vh auto;background:#1f2332;border:1px solid #394057;border-radius:20px;padding:clamp(20px,5vw,40px)}.eyebrow{letter-spacing:.18em;color:#aab8ff;font-size:.75rem}h1{font-size:clamp(1.7rem,6vw,2.4rem)}p{line-height:1.55}input,select{width:100%;box-sizing:border-box;padding:.75rem;margin:.5rem 0 1.1rem;background:#12131c;color:white;border:1px solid #68749a;border-radius:8px}button,a.cta{display:inline-block;padding:.8rem 1rem;border:0;border-radius:8px;background:#aab8ff;color:#141624;font-weight:700;text-decoration:none}button:disabled{opacity:.55}',
        'text/css; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/setup.js') return send(res, 200,
        "const secret=location.hash.slice(1);history.replaceState(null,'','/setup');if(/^[A-Za-z0-9_-]{43}$/.test(secret)){document.querySelector('[name=ticket]').value=secret;document.querySelector('button').disabled=false;}",
        'text/javascript; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, page('Connect your Dot',
        `<p>Install the bot on the configured Discord server, then run <code>/dot setup</code> as the owner.</p><a class="cta" href="${htmlEscape(inviteURL(config.clientId, config.guildId))}">Add to Discord</a>`));
      if (req.method === 'GET' && url.pathname === '/setup') return send(res, 200, page('Pair a Dot',
        '<p>Verify the same Discord account that requested this link. This portal never asks for your ChatGPT password.</p><form method="post" action="/setup/start"><input type="hidden" name="ticket"><button disabled>Continue with Discord</button></form><script src="/setup.js" defer></script>'));
      if (req.method === 'POST' && url.pathname === '/setup/start') {
        const input = await form(req);
        const binding = links.take(input.get('ticket'));
        if (!binding) return send(res, 403, page('Setup link unavailable', '<p>Run <code>/dot setup</code> again. Links expire and can only be used once.</p>'));
        const state = pending.add(binding);
        const next = new URL(discord + '/oauth2/authorize');
        next.search = new URLSearchParams({ client_id: config.clientId, scope: 'identify',
          response_type: 'code', redirect_uri: callback, state });
        return redirect(res, next.href, [cookie(oauthCookie, state)]);
      }
      if (req.method === 'GET' && url.pathname === '/discord/callback') {
        const state = url.searchParams.get('state'), code = url.searchParams.get('code');
        const binding = state && state === valueOf(req, oauthCookie) && pending.take(state);
        if (!binding || !code || !await inspect(binding)) return send(res, 403, page('Setup expired', '<p>Run <code>/dot setup</code> again.</p>'));
        const who = await identify({ code, callback, clientId: config.clientId, clientSecret: config.clientSecret });
        if (who !== binding.ownerId) return send(res, 403, page('Wrong Discord account', '<p>Run setup again with the Discord account that requested the link.</p>'));
        const session = sessions.add(binding);
        return redirect(res, '/pair', [cookie(oauthCookie, '', 0), cookie(sessionCookie, session)]);
      }
      if (req.method === 'GET' && url.pathname === '/pair') {
        const binding = sessions.peek(valueOf(req, sessionCookie));
        const channels = binding && await inspect(binding);
        if (!channels?.length) return send(res, 403, page('Setup unavailable', '<p>Run setup again from the configured server.</p>'));
        const options = channels.map(ch => `<option value="${htmlEscape(ch.id)}">${htmlEscape(ch.name)}</option>`).join('');
        return send(res, 200, page('Choose your Dot', `<p>First sign into ChatGPT on the private cloud desktop. Paste the direct link to your Dot conversation, not any password or sign-in link.</p><form method="post" action="/pair"><label for="channel">Private voice channel</label><select id="channel" name="channel" required>${options}</select><label for="dot">ChatGPT Dot conversation URL</label><input id="dot" name="dot" type="url" required maxlength="1000" placeholder="https://chatgpt.com/…"><button>Save pairing</button></form>`));
      }
      if (req.method === 'POST' && url.pathname === '/pair') {
        const sid = valueOf(req, sessionCookie);
        const binding = sessions.peek(sid);
        const input = await form(req);
        const channels = binding && await inspect(binding);
        const channelId = input.get('channel'), dotUrl = input.get('dot');
        if (!channels?.some(c => c.id === channelId) || typeof dotUrl !== 'string' || dotUrl.length > 1000 ||
            !sessions.take(sid)) return send(res, 403, page('Pairing refused', '<p>Start again from the configured Discord server.</p>'));
        await save({ ...binding, channelId, dotUrl });
        res.setHeader('Set-Cookie', cookie(sessionCookie, '', 0));
        return send(res, 200, page('Pairing saved', '<p>Return to your private voice channel and run <code>/dot join</code>. ChatGPT sign-in stays on the cloud desktop.</p>'));
      }
      send(res, 404, page('Page not found', '<p>Start from Discord.</p>'));
    } catch { if (!res.headersSent) send(res, 400, page('Setup could not continue', '<p>Check the configuration or request a new setup link.</p>')); }
  });
  return {
    server, issue(binding) {
      if (binding.ownerId !== config.ownerId || binding.guildId !== config.guildId) throw Error('Wrong server or owner.');
      return origin.origin + '/setup#' + links.add(binding);
    }
  };
}
