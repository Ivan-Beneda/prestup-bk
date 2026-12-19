import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { listen } from '../server.mjs';
import { fixture, zip } from './fixture.mjs';
import { local, shift } from '../web/clock.js';
import { sources } from '../web/sources.js';

const server = process.env.QA_BASE ? null : await listen();
const root = process.env.QA_BASE || 'http://127.0.0.1:' + server.address().port + '/';
const base = new URL(root);
base.search = '';
base.hash = '';
if (!base.pathname.endsWith('/')) base.pathname += '/';
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'msedge', headless: true });
const today = local().date;
const times = { start: shift(today, -14).replaceAll('-', ''), end: shift(today, 20).replaceAll('-', '') };
const assets = Object.entries(sources);
const failures = [];
let passed = 0;

function ready(page, mode = 'demo') {
  return page.waitForFunction(
    (mode) =>
      document.body.dataset.ready === 'true' &&
      document.body.dataset.mode === mode &&
      !document.querySelector('#connections[aria-busy]'),
    mode,
    { timeout: 85000 }
  );
}
const go = async (page, lang = 'sk') => {
  await page.goto(base.href + '?lang=' + lang);
  await ready(page);
  await page.evaluate(() => document.fonts.ready);
};
const click = (page, action) =>
  page
    .locator('[data-action="' + action + '"]:visible')
    .first()
    .click();
const lines = (page) =>
  page
    .locator('#ride .line-summary .badge')
    .evaluateAll((nodes) => nodes.map((node) => node.lastChild.textContent.trim()));
async function search(page, mode = 'demo') {
  await page.locator('#submit').click();
  await ready(page, mode);
}
async function check(name, callback, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1400, height: 875 },
    locale: 'sk-SK',
    timezoneId: 'Europe/Bratislava',
    ...options,
  });
  if (process.env.LIVE_GTFS !== '1')
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort()
    );
  const page = await context.newPage();
  page.setDefaultTimeout(11000);
  page.on('pageerror', (error) => failures.push(name + ' · ' + error.message));
  const external = [];
  context.on('request', (req) => {
    const u = new URL(req.url());
    if (u.origin !== base.origin && u.protocol.startsWith('http')) external.push(req);
  });
  try {
    await callback({ page, context, external });
    for (const request of external) {
      assert.ok(
        assets.some(([, url]) => url === request.url()),
        'Unapproved outbound request'
      );
      assert.equal(request.method(), 'GET');
      const headers = await request.allHeaders();
      assert.equal(headers.cookie, undefined);
      assert.equal(headers.referer, undefined);
    }
    passed++;
    console.log('ok', name);
  } catch (error) {
    failures.push(name + ' · ' + error.stack);
    console.error('FAIL', name);
  } finally {
    await context.close();
  }
}

async function intercept(context, apply) {
  for (const [id, url] of assets) {
    await context.route(url, async (route) => {
      const mode = apply(id);
      if (mode === 'blocked') return route.abort('failed');
      if (mode === 'delayed')
        return new Promise((resolve) => setTimeout(resolve, 2000)).then(() => route.abort().catch(() => {}));
      const range =
        typeof mode === 'object'
          ? mode
          : mode === 'expired'
            ? { start: '20200101', end: '20200131' }
            : times;
      return route.fulfill({
        status: 200,
        contentType: 'application/zip',
        headers: { 'Access-Control-Allow-Origin': base.origin },
        body:
          mode === 'invalid'
            ? Buffer.from('<html>no archive</html>')
            : zip(fixture({ city: id === 'city', ...range })),
      });
    });
  }
}
async function noOverflow(page) {
  const metrics = await page.evaluate(() => ({
    viewport: innerWidth,
    content: document.documentElement.scrollWidth,
    overlaps: [...document.querySelectorAll('.stop-row')].filter(
      (row) =>
        row.querySelector('time').getBoundingClientRect().right >
        row.querySelector('.dot').getBoundingClientRect().left
    ).length,
    broken: [...document.querySelectorAll('.times, .platform, .example-list button>span, .badge, .picker')]
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
      .map((el) => el.className),
  }));
  assert.equal(metrics.viewport, metrics.content);
  assert.equal(metrics.overlaps, 0);
  assert.deepEqual(metrics.broken, []);
}
async function validatePrint(page) {
  await page.evaluate(() => {
    window.print = () => {
      window.printed = true;
    };
  });
  await click(page, 'print');
  assert.equal(await page.evaluate(() => window.printed), true);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.alternatives').isVisible(), false);
  assert.equal(await page.locator('#source').isVisible(), false);
  assert.equal(await page.locator('.print-header').isVisible(), true);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length, 1);
  await page.emulateMedia({ media: 'screen' });
}

try {
  await check(
    'Immediate offline sample, transfer buffer and civil-midnight behavior',
    async ({ page, external }) => {
      await go(page);
      assert.deepEqual(await lines(page), ['D12', 'D4']);
      assert.match(await page.locator('#source').innerText(), /vymyslené/);
      await page.locator('#minutes').selectOption('8');
      assert.equal(await page.locator('.edited').isVisible(), true);
      await search(page);
      assert.deepEqual(await lines(page), ['D80']);
      await page.locator('#changes').selectOption('0');
      assert.equal(await page.locator('#minutes').isDisabled(), true);
      await page.locator('#time').fill('23:50');
      await search(page);
      assert.deepEqual(await lines(page), ['DN1']);
      assert.match(await page.locator('#ride-title').innerText(), /\+1/);
      await click(page, 'next-window');
      await ready(page);
      assert.equal(await page.locator('#date').inputValue(), shift(today, 1));
      assert.equal(await page.locator('#time').inputValue(), '05:50');
      await page.locator('#date').fill(shift(today, 181));
      await page.locator('#time').fill('00:01');
      await search(page);
      assert.deepEqual(await lines(page), ['DN1']);
      assert.match(await page.locator('#notices').innerText(), /Iba nočné spoje/);
      await page.locator('[data-lang=en]').click();
      assert.equal(await page.locator('html').getAttribute('lang'), 'en');
      assert.equal(new URL(page.url()).search, '?lang=en');
      assert.match(await page.locator('#source').innerText(), /fictional/);
      await validatePrint(page);
      assert.match(await page.locator('.print-header').textContent(), /NOT FOR TRAVEL/);
      assert.equal(external.length, 0);
    }
  );

  await check('Later service at the same stop, keyboard return, preserved draft and print', async ({ page }) => {
    for (const [width, lang] of [[288, 'sk'], [375, 'en'], [1280, 'en'], [1440, 'sk']]) {
      await page.setViewportSize({ width, height: 825 });
      await go(page, lang);
      await page.locator('.middle summary').first().press('Enter');
      await page.locator('#time').fill('08:15');
      const button = page.locator('[data-later="1"]');
      await button.press('Enter');
      await ready(page);
      assert.match(await page.locator('#ride-title').innerText(), /07:43/);
      assert.match(await page.locator('.recovery').innerText(), /07:28/);
      await noOverflow(page);
      await page.locator('[data-ready-in="20"]').press('Enter');
      await ready(page);
      assert.match(await page.locator('#ride-title').innerText(), /07:58/);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.readyIn), '20');
      await page.locator('[data-lang="' + (lang === 'en' ? 'sk' : 'en') + '"]').click();
      assert.equal(await page.locator('[data-ready-in="20"]').getAttribute('aria-pressed'), 'true');
      await noOverflow(page);
      await validatePrint(page);
      await page.locator('.restore').press('Enter');
      assert.ok(await button.evaluate(b => b === document.activeElement));
      assert.equal(await page.locator('.middle[open]').count(), 1);
      assert.equal(await page.locator('#time').inputValue(), '08:15');
      assert.match(await page.locator('#ride-title').innerText(), /07:06/);
      assert.ok(await page.locator('.edited').isVisible());
      await noOverflow(page);
    }
  });

  await check('Keyboard autocomplete, validation and private searches', async ({ page, external }) => {
    await go(page);
    const from = page.locator('#from');
    await from.fill('javorove skol');
    await from.press('ArrowDown');
    await from.press('Enter');
    assert.equal(await from.inputValue(), 'Javorové, Škola');
    await from.fill('Bad <query>');
    await from.press('Escape');
    assert.equal(await from.inputValue(), 'Javorové, Škola');
    const to = page.locator('#to');
    await to.fill('javorove skol');
    await to.press('ArrowDown');
    await to.press('Tab');
    await page.locator('#submit').click();
    assert.match(await page.locator('#issue').innerText(), /rôzne/);
    await to.fill('Brehov Botanicka');
    await to.press('ArrowDown');
    await to.press('Enter');
    await search(page);
    assert.deepEqual(await lines(page), ['D12', 'D4', 'D6']);
    await page.locator('.middle summary').first().click();
    assert.equal(await page.locator('.middle ol').first().isVisible(), true);
    await click(page, 'swap');
    await ready(page);
    assert.equal(await from.inputValue(), 'Brehov, Botanická záhrada');
    assert.equal(external.length, 0);
    assert.equal(new URL(page.url()).search, '?lang=sk');
  });

  await check('Results paging, enlarged stop diagram and language switches', async ({ page }) => {
    await go(page, 'en');
    await click(page, 'next-page');
    assert.equal(await page.locator('[data-pick="4"]').getAttribute('aria-pressed'), 'true');
    await page.locator('[data-pick="5"]').click();
    const choice = await page.locator('#ride-title .times').innerText();
    await page.locator('[data-lang=sk]').click();
    assert.equal(await page.locator('#ride-title .times').innerText(), choice);
    await click(page, 'map');
    await page.locator('[data-point="1"]').click();
    assert.equal(await page.locator('[data-point="1"]').getAttribute('aria-pressed'), 'true');
    assert.ok((await page.locator('#map-legend').innerText()).includes('nástupište'));
    await page.keyboard.press('Escape');
    await click(page, 'examples');
    await page.locator('[data-example="0"]').click();
    await ready(page);
    assert.deepEqual(await lines(page), ['D12', 'D4']);
  });

  await check(
    'Opt-in ZIP fixtures, platform change, exact seconds and print',
    async ({ context, page, external }) => {
      await intercept(context, () => 'ok');
      await go(page);
      assert.equal(external.length, 0);
      await click(page, 'official');
      await ready(page, 'official');
      assert.equal(external.length, 2);
      await click(page, 'examples');
      await page.locator('[data-example="0"]').click();
      await ready(page, 'official');
      assert.deepEqual(await lines(page), ['R1', 'T2']);
      assert.match(await page.locator('#ride-title').textContent(), /07:47:45/);
      assert.match(await page.locator('.timeline').innerText(), /07:37:15/);
      assert.equal(await page.locator('.walk').count(), 1);
      await page.locator('#minutes').selectOption('8');
      await search(page, 'official');
      assert.deepEqual(await lines(page), ['R1', 'T3']);
      await page.locator('[data-lang=en]').click();
      assert.match(await page.locator('#source').innerText(), /no live updates/);
      await click(page, 'coverage');
      assert.match(await page.locator('dialog').innerText(), /Regional buses/);
      await page.keyboard.press('Escape');
      await validatePrint(page);
      assert.match(await page.locator('.print-header').textContent(), /www.idsbk.sk/);
      assert.match(await page.locator('.print-header').textContent(), /CC BY 4.0/);
      assert.match(await page.locator('#attribution').textContent(), /Dopravný podnik Bratislava/);
      await click(page, 'demo');
      await ready(page);
      assert.deepEqual(await lines(page), ['D12', 'D4']);
      assert.equal(external.length, 2);
    }
  );

  await check('Download failure, retry, partial coverage and unsupported file', async ({ context, page }) => {
    let attempt = 0;
    await intercept(context, (id) =>
      attempt === 0 ? 'blocked' : attempt === 1 ? (id === 'city' ? 'invalid' : 'ok') : 'ok'
    );
    await go(page, 'en');
    await click(page, 'official');
    await page.waitForSelector('.source-failures');
    assert.equal(await page.locator('body').getAttribute('data-mode'), 'demo');
    assert.deepEqual(await lines(page), ['D12', 'D4']);
    attempt++;
    await click(page, 'official');
    await ready(page, 'official');
    assert.match(await page.locator('.source-failures').innerText(), /part of the network/);
    await click(page, 'examples');
    await page.locator('[data-example="0"]').click();
    await ready(page, 'official');
    assert.deepEqual(await lines(page), ['RT']);
    attempt++;
    await click(page, 'official');
    await page.waitForSelector('#source.real:not(:has(.source-failures))');
    await ready(page, 'official');
    assert.equal(await page.locator('.source-failures').count(), 0);
    attempt = 0;
    await click(page, 'official');
    await page.waitForSelector('.source-failures');
    assert.match(await page.locator('.source-failures').innerText(), /kept the previously loaded data/);
    assert.equal(await page.locator('body').getAttribute('data-mode'), 'official');
  });

  await check(
    'Expired feeds identify the displayed date and omitted present-day coverage',
    async ({ context, page }) => {
      await intercept(context, () => 'expired');
      await go(page, 'en');
      await click(page, 'official');
      await ready(page, 'official');
      assert.equal(await page.locator('#date').inputValue(), '2020-01-31');
      assert.match(await page.locator('#notices').innerText(), /Today is outside/);
      assert.match(await page.locator('#notices').innerText(), /31 Jan 2020/);
      assert.equal(await page.locator('#date').getAttribute('max'), '2020-02-01');
      await click(page, 'coverage');
      assert.match(await page.locator('dialog').innerText(), /Final overnight departure · 1 Feb 2020 · 00:40/);
      await page.keyboard.press('Escape');
      await page.locator('#time').fill('18:01');
      await search(page, 'official');
      await click(page, 'next-window');
      await ready(page, 'official');
      assert.equal(await page.locator('#date').inputValue(), '2020-02-01');
      assert.equal(await page.locator('#time').inputValue(), '00:01');
      assert.deepEqual(await lines(page), ['RN', 'T3']);
      assert.match(await page.locator('#notices').innerText(), /Only overnight services/);
      assert.match(await page.locator('#notices').innerText(), /00:10/);
      assert.equal(await page.locator('[data-action="next-window"]').isDisabled(), true);
      await page.locator('#time').fill('00:10');
      await search(page, 'official');
      assert.deepEqual(await lines(page), ['RN', 'T3']);
      await click(page, 'now');
      assert.match(await page.locator('#issue').innerText(), /outside/);
    }
  );

  await check('Repeated 02:01 stays unambiguous in both directions and on paper', async ({ context, page }) => {
    const autumn = {
      start: '20261024',
      end: '20261025',
      trips: [
        ['early', 'N1', 'all', [['m', '26:10:15'], ['b', '26:40:00']]],
        ['late', 'N2', 'all', [['m', '27:10:15'], ['b', '27:40:00']]],
      ],
    };
    await intercept(context, (id) => (id === 'region' ? autumn : 'blocked'));
    await go(page, 'en');
    await click(page, 'official');
    await ready(page, 'official');
    await page.locator('#date').fill('2026-10-24');
    await page.locator('#time').fill('21:01');
    await search(page, 'official');
    assert.deepEqual(await lines(page), ['N1']);
    const windowStart = () => page.locator('.results-head time').first().getAttribute('datetime');
    const before = Date.parse(await windowStart());
    await click(page, 'next-window');
    await ready(page, 'official');
    assert.equal(Date.parse(await windowStart()) - before, 21600000);
    assert.deepEqual(await lines(page), ['N2']);
    assert.match(await page.locator('#connections .coverage-warning').innerText(), /second occurrence/);
    assert.equal(await page.locator('#ride-title sup').first().innerText(), 'B');
    assert.match(await page.locator('.print-header').textContent(), /second occurrence.*UTC\+1/);
    await validatePrint(page);
    await click(page, 'next-window');
    await ready(page, 'official');
    assert.equal(await page.locator('#time').inputValue(), '08:01');
    await click(page, 'prev-window');
    await ready(page, 'official');
    assert.equal(Date.parse(await windowStart()) - before, 21600000);
    assert.deepEqual(await lines(page), ['N2']);
    await page.locator('[data-lang=sk]').click();
    assert.match(await page.locator('#connections .coverage-warning').innerText(), /druhého výskytu/);
    await page.setViewportSize({ width: 288, height: 720 });
    await noOverflow(page);
    await page.locator('#time').fill('02:01');
    await search(page, 'official');
    assert.equal(Date.parse(await windowStart()) - before, 18000000);
    assert.deepEqual(await lines(page), ['N1']);
    assert.match(await page.locator('#connections .coverage-warning').innerText(), /prvého výskytu/);
    assert.deepEqual(await page.locator('.options-list .times time:first-child sup').allTextContents(), ['A', 'B']);
    await noOverflow(page);
  });

  await check('Cancelling an in-flight download keeps the example operational', async ({ context, page }) => {
    await intercept(context, () => 'delayed');
    await go(page);
    await click(page, 'official');
    await click(page, 'cancel');
    assert.equal(await page.locator('#controls').isEnabled(), true);
    await page.locator('[data-pick="1"]').click();
    assert.deepEqual(await lines(page), ['D80']);
  });

  await check(
    'Mobile widths, touch stop selection, expanded and collapsed detail',
    async ({ page }) => {
      await go(page);
      for (const w of [288, 300, 320, 360, 375, 390, 430, 611, 621, 730, 860, 861, 900, 930, 980, 1024, 1200, 1440]) {
        await page.setViewportSize({ width: w, height: 820 });
        await noOverflow(page);
      }
      await page.setViewportSize({ width: 360, height: 740 });
      await page.locator('#from').tap();
      await page.locator('#from').fill('Javorove');
      await page.locator('#from-options [role=option]').first().tap();
      assert.equal(await page.locator('#from').getAttribute('aria-expanded'), 'false');
      await click(page, 'examples');
      await noOverflow(page);
      await page.locator('[data-example="0"]').tap();
      await ready(page);
      await page.locator('[data-pick="1"]').tap();
      await page.waitForFunction(() => document.activeElement?.id === 'ride');
      await click(page, 'map');
      await noOverflow(page);
      await click(page, 'close');
      await click(page, 'back-results');
      assert.equal(await page.evaluate(() => document.activeElement.dataset.pick), '1');
      assert.equal(await page.locator('.option:focus').getAttribute('aria-pressed'), 'true');
    },
    { hasTouch: true, viewport: { width: 390, height: 844 }, locale: 'en-US' }
  );

  await check(
    'Same-origin portfolio embed follows height changes and keeps modal visible',
    async ({ context, page }) => {
      const host = new URL('__test_embed__.html', base).href;
      await context.route(host, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body:
            '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}iframe{display:block;width:100%;border:0}</style>' +
            '<div style="height:320px"></div><iframe title="route" src="' +
            base.href +
            '?lang=sk"></iframe>' +
            '<script>onmessage=e=>{if(e.origin===location.origin&&e.data.kind==="lab-height"){document.querySelector("iframe").height=e.data.value;window.last=e.data.value}}</script>',
        })
      );
      await page.goto(host);
      const frame = page.frames().find((f) => f.parentFrame());
      await ready(frame);
      await page.waitForFunction(() => window.last > 700);
      const before = await page.evaluate(() => window.last);
      await frame.locator('.middle summary').first().click();
      await page.waitForFunction((initial) => window.last > initial, before);
      await frame.locator('.geo button').click();
      const box = await frame.locator('dialog').boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height + 1);
      await frame.locator('[data-action=close]').click();
      await page.setViewportSize({ width: 380, height: 720 });
      await page.waitForFunction((initial) => window.last > initial + 300, before);
      await frame.locator('footer [data-action=about]').click();
      const small = await frame.locator('dialog').boundingBox();
      assert.ok(small.y >= 0 && small.y + small.height <= page.viewportSize().height + 1);
    }
  );

  if (process.env.LIVE_GTFS === '1')
    await check('Direct ArcGIS CORS in Edge (no fixtures)', async ({ page, external }) => {
      await go(page);
      await click(page, 'official');
      await ready(page, 'official');
      assert.equal(external.length, 2);
      assert.equal(await page.locator('.source-failures').count(), 0);
      await click(page, 'coverage');
      assert.equal(await page.locator('dialog section').count(), 2);
      await click(page, 'close');
      await click(page, 'examples');
      await page.locator('[data-example="0"]').click();
      await ready(page, 'official');
      assert.ok((await lines(page)).length > 0, 'Check current example coverage');
      await validatePrint(page);
      for (const w of [320, 375, 620, 740, 900, 1140, 1440]) {
        await page.setViewportSize({ width: w, height: 825 });
        await noOverflow(page);
      }
    });

  console.log(passed, 'passed in', browser.version());
  if (failures.length) throw Error(failures.join('\n'));
} finally {
  await browser.close();
  server?.close();
}
