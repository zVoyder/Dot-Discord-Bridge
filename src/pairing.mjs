import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { dotURL } from './dot-call.mjs';

export const snowflake = /^\d{16,22}$/;
const ttl = 5 * 60 * 1000;
const key = () => randomBytes(32).toString('base64url');

export function issueStore(now = Date.now) {
  const values = new Map();
  return {
    add(value, life = ttl) {
      for (const [k,v] of values) if (v.until <= now()) values.delete(k);
      if (values.size >= 64) throw new Error('Try again later.');
      const id = key();
      values.set(id, { value, until: now() + life });
      return id;
    },
    peek(id) {
      const row = values.get(id);
      return row?.until > now() ? row.value : undefined;
    },
    take(id) {
      const row = this.peek(id);
      values.delete(id);
      return row;
    }
  };
}

export function inviteURL(clientId, guildId) {
  if (!snowflake.test(clientId) || !snowflake.test(guildId)) throw Error('Invalid Discord IDs.');
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id: clientId, scope: 'bot applications.commands',
    // View Channel, Connect, Speak. Never Administrator.
    permissions: '3146752', guild_id: guildId, disable_guild_select: 'true', integration_type: '0'
  });
  return url.href;
}

export function bindingStore(path, ownerId, guildId) {
  const file = resolve(path);
  const validate = row => {
    if (!row || row.ownerId !== ownerId || row.guildId !== guildId || !snowflake.test(row.channelId)) {
      throw Error('Pairing belongs to a different owner or server.');
    }
    const clean = dotURL(row.dotUrl);
    if (!/^\/(?:c|dots?|d|u)\//.test(clean.pathname)) throw Error('Use the private Dot conversation URL.');
    return { ownerId, guildId, channelId: row.channelId, dotUrl: clean.href };
  };
  return {
    read() {
      try { return validate(JSON.parse(readFileSync(file, 'utf8'))); }
      catch (err) { if (err.code === 'ENOENT') return null; throw err; }
    },
    write(row) {
      const clean = validate(row);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const tmp = file + '.' + key();
      writeFileSync(tmp, JSON.stringify(clean) + '\n', { mode: 0o600, flag: 'wx' });
      renameSync(tmp, file);
      return clean;
    }
  };
}
