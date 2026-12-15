// A scripted phone playtest of /play: a touch screen (hasTouch, isMobile) at phone sizes, driven by real multi-touch
// (CDP Input.dispatchTouchEvent), so both sticks can be held at once. At each size it screenshots the start screen,
// starts with a tap, walks with the left stick while the right one aims and punches, presses KICK, GRAB and DASH,
// pauses with a tap on the score, toggles sound, resumes, then ends a run to tap out of the game-over screen, and
// screenshots each step. Logs the game's phase changes, and exits 1 if one doesn't come.
//   node tools/phone.mjs --sizes 844x390,915x412,390x844 --out <dir>
// --sizes  WxH, comma-separated (844x390,915x412,390x844; a portrait size only checks the "turn your phone" screen)
// --dpr    the pixel ratio (2.625, a Pixel 6)    --out  directory for <step>-<W>x<H>.jpg (a temp dir)
// --dist, --swiftshader  see lib.mjs
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIST, GL_ARGS } from '../playwright.config.js';
import { args } from './lib.mjs';

const a = args({ sizes: '844x390,915x412,390x844', dpr: 2.625, out: '', dist: DIST, swiftshader: false });
const out = a.out ? resolve(a.out) : mkdtempSync(join(tmpdir(), 'phone-'));
mkdirSync(out, { recursive: true });
const here = fileURLToPath(new URL('.', import.meta.url));
const port = 4300 + Math.floor(Math.random() * 500);
const server = spawn(process.execPath, [join(here, '..', 'serve.mjs'), a.dist, String(port)], { stdio: 'ignore' });
const channel = process.env.PW_CHANNEL ?? 'chrome';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), args: a.swiftshader ? GL_ARGS : ['--enable-gpu', '--ignore-gpu-blocklist'] });
const wait = ms => new Promise(r => setTimeout(r, ms));
let failed = false;

try {
  for (const [w, h] of String(a.sizes).split(',').map(s => s.split('x').map(Number))) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: a.dpr, hasTouch: true, isMobile: true });
    const logs = [];
    page.on('console', m => logs.push(m.text()));
    page.on('pageerror', e => { failed = true; console.error(`${w}x${h} page error:`, e.message); });
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const shot = name => page.screenshot({ path: join(out, `${name}-${w}x${h}.jpg`), type: 'jpeg', quality: 80 });
    const phases = () => logs.map(l => l.match(/phase (\w+)/)?.[1]).filter(Boolean);
    const phase = () => phases().at(-1);
    const until = async (want, ms = 5000) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (phase() === want) return true;
      failed = true; console.error(`${w}x${h}: wanted phase ${want}, got ${phase()}`); return false;
    };
    const tap = async (x, y) => { await touch('touchStart', [{ x, y, id: 9 }]); await wait(60); await touch('touchEnd', []); };
    for (let i = 0; ; i++) {
      try { await page.goto(`http://127.0.0.1:${port}/play/`); break; } catch (e) { if (i > 50) throw e; await wait(100); }
    }
    if (h > w) {   // held upright: the page asks to turn, and that is all there is to check
      await page.waitForTimeout(1500);
      const turn = await page.locator('.turn').isVisible();
      // and the way out: the Back link must be on top of it, not under.
      const back = await page.evaluate(() => {
        const r = document.querySelector('.back').getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.classList.contains('back');
      });
      console.log(`${w}x${h}: "turn your phone" ${turn ? 'shown' : 'MISSING'}, Back ${back ? 'on top' : 'COVERED'}`);
      failed ||= !turn || !back;
      await shot('portrait');
      await page.close();
      continue;
    }
    await page.waitForFunction(() => document.getElementById('game')?.width > 300, null, { timeout: 150_000 });
    await until('start', 150_000);
    await wait(1000);
    await shot('1-start');
    await tap(w / 2, h / 2);
    await until('playing');
    await wait(800);
    // Both sticks at once: the left walks right, the right aims up the screen (and punches while held).
    const ls = { x: 84, y: h - 84 }, rs = { x: w - 84, y: h - 84 };
    await touch('touchStart', [{ ...ls, id: 1 }, { ...rs, id: 2 }]);
    for (let k = 1; k <= 10; k++) {
      await touch('touchMove', [{ x: ls.x + 5 * k, y: ls.y, id: 1 }, { x: rs.x, y: rs.y - 5 * k, id: 2 }]);
      await wait(30);
    }
    await wait(900);
    await shot('2-sticks');
    await touch('touchEnd', []);
    // The buttons arc over the right stick where game_core::touch::Layout puts them (the UI is on the canvas, so
    // there is nothing in the page to locate): the same numbers as Layout::radius and Layout::button.
    const r = Math.min(Math.max(Math.min(w, h) * 0.085, 24), 40), ring = 56 + r + 10;
    for (const [name, ang] of [['kick', -Math.PI / 2], ['grab', -Math.PI * 0.75], ['dash', Math.PI]]) {
      await tap(rs.x + Math.cos(ang) * ring, rs.y + Math.sin(ang) * ring);
      await wait(400);
      if (name === 'kick') await shot('3-kick');
    }
    await tap(w - 80, 30);
    await until('paused');
    await wait(800);
    await shot('4-paused');
    await tap(w * 0.78, h * 0.86);   // the sound toggle, in the bottom-right corner (input::SOUND_CORNER)
    await wait(300);
    if (phase() !== 'paused') { failed = true; console.error(`${w}x${h}: the sound toggle left the pause screen`); }
    await shot('5-sound');
    await tap(w / 4, h * 0.9);   // low on the left, under "Tap to resume"
    await until('playing');
    // The game-over screen, and out of it: a run ended on cue by the demo knobs (two seconds on the clock, one health).
    await page.goto(`http://127.0.0.1:${port}/play/?timer=2&hp=1`);
    await page.waitForFunction(() => document.getElementById('game')?.width > 300, null, { timeout: 150_000 });
    await until('start', 150_000);
    await wait(1000);
    await tap(w / 2, h / 2);
    await until('playing');
    await until('over', 15_000);
    await wait(1000);
    await shot('6-over');
    await tap(w / 2, h / 2);
    await until('playing');
    console.log(`${w}x${h}: phases ${phases().join(' > ')}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
console.log(`screens in ${out}`);
process.exit(failed ? 1 : 0);
