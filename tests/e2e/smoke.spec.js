// Visitor-facing smoke checks against the built site. Asserts what a visitor would notice (the page renders,
// text is readable, nothing errors), never pixel-exact shader output.
import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIST } from './playwright.config.js';
import { HOME, collectErrors, hasGl, litFraction } from './helpers.js';

test.describe('homepage', () => {
  test('hero renders WebGL text and animates with no console errors', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(HOME);
    await expect.poll(() => hasGl(page), { message: 'html.gl is set once the first frame is drawn' }).toBe(true);

    const canvas = page.locator('#c');
    await expect(canvas).toBeVisible();
    await expect(page.locator('.name')).toHaveText(/David\s*Slayback/i);
    await expect(page.locator('.tagline')).toHaveText(/\S/);

    // The name is drawn by WebGL (its DOM copy is transparent), so its box on the canvas must be lit.
    const nameBox = await page.locator('.name').boundingBox();
    expect(await litFraction(page, await page.screenshot({ clip: nameBox })), 'the name is lit on the canvas').toBeGreaterThan(0.02);

    // The rAF loop is running: frames 500 ms apart differ.
    const a = await canvas.screenshot();
    await page.waitForTimeout(500);
    const b = await canvas.screenshot();
    expect(a.equals(b), 'hero canvas changes between frames').toBe(false);

    expect(errors).toEqual([]);
  });
});

test.describe('games', () => {
  test('every game has a card with its art, title link and a play link', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(HOME);
    const cards = page.locator('#games .card');
    await expect(cards.locator('h3')).toHaveText(['Skifire', 'Out of the Box', 'Repo Hunter', 'The Network', 'Salvage Directive', 'Earthsiege 2', 'Escape the box']);
    for (const card of await cards.all()) {
      const art = card.locator('.art');
      await art.scrollIntoViewIfNeeded();
      if (await art.evaluate(el => el.tagName === 'IMG')) await expect.poll(() => art.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
      await expect(card.locator('h3 a')).toHaveAttribute('href', /\S/);
      await expect(card.locator('.links a').filter({ hasText: /Play|Launch/ })).toHaveCount(1);
    }
    expect(errors).toEqual([]);
  });

});

test.describe('projects', () => {
  test('every project has a card with its art and a write-up link', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(HOME);
    const cards = page.locator('#projects .card');
    await expect(cards.locator('h3')).toHaveText(['crucible', 'ThothAI', 'Idea Factory', 'Deterministic trading assistant']);
    for (const card of await cards.all()) {
      const art = card.locator('.art');
      await art.scrollIntoViewIfNeeded();
      if (await art.evaluate(el => el.tagName === 'IMG')) await expect.poll(() => art.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
      await expect(card.locator('h3 a')).toHaveAttribute('href', /^[a-z-]+\/$/);
    }
    await page.locator('.topnav').getByRole('link', { name: 'Projects' }).click();
    await expect(page).toHaveURL(/#projects$/);
    expect(errors).toEqual([]);
  });
});

test.describe('contact', () => {
  test('the email link is built in the page, never served in the HTML', async ({ page }) => {
    const errors = collectErrors(page);
    const html = await (await page.request.get('/')).text();
    expect(html).not.toContain('david@davidslayback.dev');
    await page.goto(HOME);
    const email = page.locator('#contact a.email');
    await expect(email).toHaveText('david@davidslayback.dev');
    await expect(email).toHaveAttribute('href', 'mailto:david@davidslayback.dev');
    await expect(page.locator('#contact .links a')).toHaveText(['david@davidslayback.dev', 'Résumé (PDF)', 'GitHub ↗', 'LinkedIn ↗', 'Music on Suno ↗']);
    await expect(page.getByRole('link', { name: 'LinkedIn ↗' })).toHaveAttribute('href', 'https://www.linkedin.com/in/david-slayback/');
    await expect(page.getByRole('link', { name: 'Music on Suno ↗' })).toHaveAttribute('href', 'https://suno.com/@david_slayback2010');
    expect(errors).toEqual([]);
  });

  test('the résumé is a PDF with the public contact details only', async ({ page }) => {
    await page.goto(HOME);
    await expect(page.locator('.topnav').getByRole('link', { name: 'Résumé' })).toHaveAttribute('href', 'resume.pdf');
    const res = await page.request.get('/resume.pdf');
    expect(res.status()).toBe(200);
    const body = await res.body();
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    // Fonts are subset and streams deflated, so the old details can't be grepped from the bytes; the build script
    // asserts them away from the extracted text. Here: no Gmail address in any uncompressed part (metadata, links).
    expect(body.toString('latin1')).not.toMatch(/gmail/i);
  });
});

test.describe('write-ups', () => {
  const pages = [
    ['/skifire/', 'Skifire', 'Games'], ['/earthsiege2/', 'Earthsiege 2', 'Games'], ['/repo-hunter/', 'Repo Hunter', 'Games'],
    ['/the-network/', 'The Network', 'Games'], ['/salvage-directive/', 'Salvage Directive', 'Games'],
    ['/crucible/', 'crucible', 'Projects'], ['/thothai/', 'ThothAI', 'Projects'], ['/idea-factory/', 'Idea Factory', 'Projects'],
    ['/trading-assistant/', 'Deterministic trading assistant', 'Projects'],
  ];
  for (const [path, title, section] of pages) {
    test(`${path} renders its write-up and links home`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(path);
      await expect(page.locator('h1')).toHaveText(title);
      // Lazy images load as they near the viewport, so each is scrolled to, as a reader would.
      for (const img of await page.locator('main img').all()) {
        await img.scrollIntoViewIfNeeded();
        await expect.poll(() => img.evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
      }
      await page.getByRole('link', { name: section }).click();
      await expect(page).toHaveURL(new RegExp(`/#${section.toLowerCase()}$`));
      expect(errors).toEqual([]);
    });
  }
});

test.describe('search engines', () => {
  const SITE = 'https://davidslayback.dev';
  // Every page in the build except /play, which production never ships (SKIP_GAME=1).
  const indexable = readdirSync(DIST, { recursive: true }).map(f => f.replaceAll('\\', '/'))
    .filter(f => /(^|\/)index\.html$/.test(f) && !f.startsWith('play/'))
    .map(f => `/${f.replace(/index\.html$/, '')}`).sort();

  test('robots.txt names the sitemap, and the sitemap lists exactly the indexable pages', async ({ page }) => {
    const robots = await page.request.get('/robots.txt');
    expect(await robots.text()).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    const sitemap = await (await page.request.get('/sitemap.xml')).text();
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(SITE, '')).sort();
    expect(locs, 'a page was added or removed without updating site/sitemap.xml').toEqual(indexable);
  });

  for (const path of indexable) {
    test(`${path} names its own canonical URL and a share image that exists`, async ({ page }) => {
      await page.goto(path);
      const attr = (sel, name) => page.locator(sel).getAttribute(name);
      expect(await attr('link[rel=canonical]', 'href')).toBe(SITE + path);
      expect(await attr('meta[property="og:url"]', 'content')).toBe(SITE + path);
      expect(await attr('meta[property="og:description"]', 'content')).toBe(await attr('meta[name=description]', 'content'));
      const image = await attr('meta[property="og:image"]', 'content');
      expect(image.startsWith(`${SITE}/`), 'og:image is absolute').toBe(true);
      expect((await page.request.get(image.replace(SITE, ''))).status()).toBe(200);
    });
  }

  test('a missing page has a noindex 404 page, so Pages stops answering it with the homepage', () => {
    const notFound = readFileSync(join(DIST, '404.html'), 'utf8');
    expect(notFound).toContain('<meta name="robots" content="noindex">');
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('shows a still frame', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(HOME);
    await expect.poll(() => hasGl(page)).toBe(true);
    const canvas = page.locator('#c');
    const a = await canvas.screenshot();
    await page.waitForTimeout(500);
    const b = await canvas.screenshot();
    expect(a.equals(b), 'canvas pixels identical 500 ms apart').toBe(true);
    expect(await litFraction(page, a), 'the still frame is not blank').toBeGreaterThan(0.01);
    expect(errors).toEqual([]);
  });
});

test.describe('/play', () => {
  test('game loads with no console errors', async ({ page }) => {
    test.setTimeout(180_000);
    const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
    if (process.env.REQUIRE_GAME) expect(built, `REQUIRE_GAME is set but ${DIST}/play/game_bg.wasm is missing`).toBe(true);
    test.skip(!built, 'game not in this build (dist/play/game_bg.wasm missing; SKIP_GAME=1 builds omit it)');

    const errors = collectErrors(page);
    await page.goto('/play/');
    // Bevy sizes the canvas to its parent once the app is running (an unstarted canvas is 300 px wide).
    await page.waitForFunction(() => document.getElementById('game').width !== 300, null, { timeout: 150_000 });
    await page.waitForTimeout(2000);
    // winit starts Bevy's loop by throwing out of init(); the page catches it, but Chrome may still log it.
    expect(errors.filter(e => !e.includes('Using exceptions for control flow'))).toEqual([]);
  });

  test('the start overlay shows with the tour clip, a click starts the game and Esc pauses it', async ({ page }) => {
    test.setTimeout(180_000);
    const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
    if (process.env.REQUIRE_GAME) expect(built).toBe(true);
    test.skip(!built, 'game not in this build');
    const errors = collectErrors(page);
    const logs = [];
    page.on('console', m => logs.push(m.text()));
    const after = (from, text) => () => logs.slice(from).some(l => l.includes(text));
    await page.goto('/play/');
    await expect.poll(after(0, 'phase start'), { timeout: 150_000 }).toBe(true);
    const canvas = page.locator('#game'), tour = page.locator('#tour');
    await page.waitForTimeout(1000);
    // The tour clip shows beside the start screen's text, playing.
    await expect(tour).toBeVisible();
    await expect.poll(() => page.evaluate(() => { const v = document.querySelector('#tour video'); return !v.paused && v.readyState >= 2; })).toBe(true);
    // The overlay dims the box behind it (the controls' text is small): far fewer bright pixels until it starts. The
    // bar is 0.5: G4's pale muted arena still clears 0.35 under the overlay (55% both ways; at 0.5, 2% against 56%).
    // The clip is masked out: it's bright on purpose.
    const dimmed = await litFraction(page, await canvas.screenshot({ mask: [tour], maskColor: '#000' }), 0.5);
    let from = logs.length;
    await canvas.click();
    await expect.poll(after(from, 'phase playing')).toBe(true);
    await page.waitForTimeout(1000);
    const lit = await litFraction(page, await canvas.screenshot(), 0.5);
    expect(lit, `the overlay is gone (lit ${lit} vs ${dimmed} under it)`).toBeGreaterThan(dimmed * 3);
    await expect(tour, 'the clip goes during play').toBeHidden();
    expect(logs.slice(from).some(l => l.includes('phase paused')), 'the focused page keeps playing').toBe(false);
    from = logs.length;
    await page.keyboard.press('Escape');
    await expect.poll(after(from, 'phase paused')).toBe(true);
    await expect(tour, 'and comes back on the pause screen').toBeVisible();
    expect(errors.filter(e => !e.includes('Using exceptions for control flow'))).toEqual([]);
  });

  test.describe('on a phone held sideways', () => {
    // A phone's pixel ratio (2.625, a Pixel 6): the game must still lay out in CSS pixels.
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 }, deviceScaleFactor: 2.625 });

    test('a tap starts the game and a tap on the HUD pauses it (Q78)', async ({ page }) => {
      test.setTimeout(180_000);
      const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
      if (process.env.REQUIRE_GAME) expect(built).toBe(true);
      test.skip(!built, 'game not in this build');
      const errors = collectErrors(page);
      const logs = [];
      page.on('console', m => logs.push(m.text()));
      const after = (from, text) => () => logs.slice(from).some(l => l.includes(text));
      await page.goto('/play/');
      await expect.poll(after(0, 'phase start'), { timeout: 150_000 }).toBe(true);
      const box = await page.locator('#game').boundingBox();
      expect(box.width, 'on a touch screen the game fills the screen').toBeGreaterThan(840);
      // winit sizes the canvas by the pixel ratio the page reports, and the game fixes its scale factor at 1, so the
      // page reports 1: otherwise the HUD and sticks come out 2-3x too small on a phone (seen in the Android app).
      expect(await page.evaluate(() => [devicePixelRatio, 'devicePixelContentBoxSize' in ResizeObserverEntry.prototype]),
        'the game sees a pixel ratio of 1').toEqual([1, false]);
      expect(await page.evaluate(() => document.getElementById('game').width), 'canvas in CSS pixels').toBeLessThan(850);
      await page.waitForTimeout(1000);   // a screen ignores taps for its first 0.6 s
      let from = logs.length;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect.poll(after(from, 'phase playing')).toBe(true);
      await page.waitForTimeout(500);
      from = logs.length;
      await page.touchscreen.tap(box.x + box.width - 80, box.y + 30);
      await expect.poll(after(from, 'phase paused')).toBe(true);
      expect(errors.filter(e => !e.includes('Using exceptions for control flow'))).toEqual([]);
    });
  });

  // A visitor's browser starts the game's audio suspended until they interact (the autoplay policy); test browsers
  // let it run, so these suspend it themselves. Sound is muted by default; `slayback-sound` turns it on.
  test("suspended game audio wakes on the first key press", async ({ page }) => {
    test.setTimeout(180_000);
    const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
    if (process.env.REQUIRE_GAME) expect(built).toBe(true);
    test.skip(!built, 'game not in this build');
    const logs = [];
    page.on('console', m => logs.push(m.text()));
    await page.goto('/play/');
    await expect.poll(() => logs.some(l => l.includes('phase start')), { timeout: 150_000 }).toBe(true);
    const states = () => page.evaluate(() => (window.gameAudio || []).map(c => c.state));
    expect((await states()).length, 'the game made its audio context').toBeGreaterThan(0);
    await page.evaluate(() => Promise.all(window.gameAudio.map(c => c.suspend())));
    expect(await states()).not.toContain('running');
    await page.keyboard.press('Enter');
    await expect.poll(states).toEqual((await states()).map(() => 'running'));
  });

  test('with sound on, the demo fight is audible', async ({ page }) => {
    test.setTimeout(180_000);
    const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
    if (process.env.REQUIRE_GAME) expect(built).toBe(true);
    test.skip(!built, 'game not in this build');
    // The loudest sample the game hands the browser (cpal writes each block with copyToChannel).
    await page.addInitScript(() => {
      localStorage.setItem('slayback-sound', 'on');
      window.peak = 0;
      const copy = AudioBuffer.prototype.copyToChannel;
      AudioBuffer.prototype.copyToChannel = function (src, ...rest) {
        for (const v of src) window.peak = Math.max(window.peak, Math.abs(v));
        return copy.call(this, src, ...rest);
      };
    });
    await page.goto('/play/?demo=1');
    await expect.poll(() => page.evaluate(() => window.peak), { timeout: 150_000 }).toBeGreaterThan(0.1);
  });

  test('a scripted run climbs out to box 2 with no console errors', async ({ page }) => {
    test.setTimeout(180_000);
    const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
    if (process.env.REQUIRE_GAME) expect(built).toBe(true);
    test.skip(!built, 'game not in this build');
    const errors = collectErrors(page);
    const logs = [];
    page.on('console', m => logs.push(m.text()));
    // The demo's stairs run: a debris staircase up past each rim, and the player walks out of box after box.
    await page.goto('/play/?demo=1&stairs=1');
    await expect.poll(() => logs.some(l => l.includes('box 2 started')), { timeout: 120_000 }).toBe(true);
    expect(errors.filter(e => !e.includes('Using exceptions for control flow'))).toEqual([]);
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('the game softens its flashes and sparks', async ({ page }) => {
      test.setTimeout(180_000);
      const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
      if (process.env.REQUIRE_GAME) expect(built).toBe(true);
      test.skip(!built, 'game not in this build');
      const logs = [];
      page.on('console', m => logs.push(m.text()));
      await page.goto('/play/');
      await page.waitForFunction(() => document.getElementById('game').width !== 300, null, { timeout: 150_000 });
      // Besides softer flashes and fewer bursts, the game drops the screen shake and the squash, and says so.
      await expect.poll(() => logs.some(l => l.includes('comfort: reduced motion on (no shake or squash'))).toBe(true);
    });
  });

  test('?motion=reduce turns reduced motion on without the media query', async ({ page }) => {
    test.setTimeout(180_000);
    const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
    if (process.env.REQUIRE_GAME) expect(built).toBe(true);
    test.skip(!built, 'game not in this build');
    const logs = [];
    page.on('console', m => logs.push(m.text()));
    await page.goto('/play/?motion=reduce');
    await page.waitForFunction(() => document.getElementById('game').width !== 300, null, { timeout: 150_000 });
    await expect.poll(() => logs.some(l => l.includes('comfort: reduced motion on'))).toBe(true);
  });

  test('the demo fight plays its beats under reduced motion with no console errors', async ({ page }) => {
    test.setTimeout(180_000);
    const built = existsSync(join(DIST, 'play', 'game_bg.wasm'));
    if (process.env.REQUIRE_GAME) expect(built).toBe(true);
    test.skip(!built, 'game not in this build');
    const errors = collectErrors(page);
    const logs = [];
    page.on('console', m => logs.push(m.text()));
    // The scripted fight by synthetic key presses: a punch, a kick, a drop-kick and a spin-throw, each a kill.
    await page.goto('/play/?demo=1&motion=reduce');
    for (const beat of ['demo: punch', 'demo: kick', 'demo: drop-kick', 'demo: spin-throw']) {
      await expect.poll(() => logs.some(l => l.includes(beat)), { timeout: 150_000 }).toBe(true);
    }
    expect(logs.some(l => l.includes('comfort: reduced motion on')), 'reduced motion from the query').toBe(true);
    expect(errors.filter(e => !e.includes('Using exceptions for control flow'))).toEqual([]);
  });
});
