#!/usr/bin/env node
// Run only on a cloud host you control. Sign in yourself in the dedicated browser
// profile. No passwords, cookies or Discord-supplied URLs are accepted by this script.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const names = { start: /^(Call|Start call|Chiama|Avvia chiamata)$/i,
  end: /^(End call|Hang up|Leave call|Termina chiamata|Chiudi chiamata|Riaggancia)$/i };
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function dotURL(value) {
  const url = new URL(value);
  if (url.origin !== 'https://chatgpt.com' || url.username || url.password ||
      (url.pathname === '/' && !url.search && !url.hash)) {
    throw new Error('Use an exact HTTPS ChatGPT Dot conversation URL, not a Discord input.');
  }
  return url;
}

function control(page, key, explicit) {
  return explicit ? page.locator(explicit) : page.getByRole('button', { name: names[key] });
}

export async function activateCall(page, opts = {}) {
  const start = control(page, 'start', opts.startSelector);
  const end = control(page, 'end', opts.endSelector);
  const deadline = Date.now() + (opts.timeout ?? 30000);
  let clicked = false;
  while (Date.now() < deadline) {
    if (new URL(page.url()).origin !== opts.origin || (opts.pathname &&
        new URL(page.url()).pathname !== opts.pathname)) {
      throw new Error('Unexpected page. Sign in manually or check the configured conversation.');
    }
    const ends = await end.count();
    if (ends > 1) throw new Error('Multiple hang-up controls. Set an exact selector.');
    if (ends === 1 && await end.isVisible()) return { started: clicked, end };
    if (!clicked) {
      const starts = await start.count();
      if (starts > 1) throw new Error('Multiple call controls. Set an exact selector.');
      if (starts === 1 && await start.isVisible() && await start.isEnabled()) {
        // Never retry the click if the connection takes time.
        await start.click({ timeout: 5000 });
        clicked = true;
      }
    }
    await sleep(250);
  }
  throw new Error(clicked
    ? 'Call was requested but no active-call control appeared.'
    : 'No call button found. Check sign-in, availability and the button selector.');
}

async function main() {
  const mode = process.argv[2] ?? '';
  if (!['--setup', '--call'].includes(mode)) throw new Error('Use --setup or --call.');
  const url = dotURL(process.env.DOT_URL ?? '');
  const profile = resolve(process.env.DOT_PROFILE_DIR ?? '.dot-call-profile');
  const { chromium } = await import('playwright');
  const context = await chromium.launchPersistentContext(profile, {
    headless: false, ...(process.env.DOT_CHROME_CHANNEL ? { channel: process.env.DOT_CHROME_CHANNEL } : {})
  });
  const page = context.pages()[0] ?? await context.newPage();
  let end, monitor;
  const keepAlive = new Promise(resolve => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
    context.once('close', resolve);
  });
  try {
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (mode === '--setup') {
      console.log('Sign in manually, open the exact conversation and set browser audio permissions.');
      await keepAlive;
      return;
    }
    const result = await activateCall(page, {
      origin: url.origin, pathname: url.pathname,
      startSelector: process.env.DOT_START_SELECTOR, endSelector: process.env.DOT_END_SELECTOR
    });
    if (!result.started) throw new Error('An existing call was found; refusing to attach it to Discord.');
    end = result.end;
    console.log(JSON.stringify({ event: 'dot-call-ui-active', started: true }));
    const ended = new Promise((resolve) => {
      monitor = setInterval(async () => {
        if (page.isClosed() || !await end.isVisible().catch(() => false)) resolve();
      }, 1000);
    });
    await Promise.race([keepAlive, ended]);
  } finally {
    clearInterval(monitor);
    if (!page.isClosed() && end && await end.isVisible().catch(() => false)) {
      await end.click({ timeout: 1500 }).catch(() => {});
    }
    await context.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(err => { console.error(err.message); process.exitCode = 1; });
}

