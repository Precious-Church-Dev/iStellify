// Browser checks use synthetic localhost accounts only.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw Error('Localhost only');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }),
  errors = [];
page.on('pageerror', (e) => errors.push(e.message));
async function shot(name) {
  const b = await page.screenshot({ type: 'jpeg', quality: 65, fullPage: false });
  console.log('UI_IMAGE_' + name + '=' + b.toString('base64'));
}
try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Welcome back' }).waitFor();
  await shot('login');
  await page.locator('input[name=pcm]').fill('PCM0003');
  await page.locator('input[name=password]').fill(process.env.DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'StelliStat', exact: true, level: 1 }).waitFor();
  await page.getByRole('heading', { name: 'StelliPath', exact: true }).waitFor();
  assert.equal(await page.locator('.stellipath-countdowns li').count(), 4);
  assert.equal(await page.locator('.stellipath-code').textContent(), 'PCM0003');
  const profileResponse = await page.request.get(base + '/api/app');
  assert.ok(profileResponse.ok());
  const { profile } = await profileResponse.json();
  const fragments = page.locator('.stellipath-identity .stellipath-fragments');
  assert.equal(await fragments.locator('span').textContent(), 'StelliFrag earned');
  assert.equal(
    await fragments.locator('b').textContent(),
    profile.stellar_fragments.toLocaleString('en-US'),
  );
  assert.equal(
    await page.locator('.sidebar').getByRole('button', { name: 'StelliAd', exact: true }).count(),
    0,
  );
  assert.equal(
    await page
      .locator('.sidebar')
      .getByRole('button', { name: 'StelliTithes', exact: true })
      .count(),
    0,
  );
  const welcome = page.locator('.stelli-companion.is-welcoming');
  await welcome.getByRole('status').filter({ hasText: /Welcome to iStellify/ }).waitFor();
  await page.waitForFunction(() =>
    document.querySelector('.stelli-companion.is-welcoming')?.getBoundingClientRect().width > 230
  );
  await page.waitForFunction(() =>
    document.querySelector('.stelli-companion.is-docked')?.getBoundingClientRect().width < 110
  );
  await shot('dashboard');
  await page.getByRole('navigation', { name: 'Church modules' })
    .getByRole('button', { name: 'StelliCare', exact: true }).click();
  const memberCareTabs = page.getByRole('navigation', { name: 'StelliCare sections' });
  await memberCareTabs.getByRole('button', { name: 'StelliCareBoard', exact: true }).waitFor();
  await memberCareTabs.getByRole('button', { name: 'StellAppoint', exact: true }).waitFor();
  assert.equal(await memberCareTabs.getByRole('button', { name: 'StelliCareCheck', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'StelliCoach', exact: true }).click();
  await page.getByRole('heading', { name: 'Synthetic guide' }).waitFor();
  await shot('coach');
  await page.locator('.sidebar').getByRole('button', { name: 'iStellify', exact: true }).click();
  await page.getByRole('button', { name: 'StelliLight', exact: true }).click();
  await page.locator('.habit-card').filter({ hasText: 'iRead' }).click();
  await page.getByRole('heading', { name: 'iReadCard', exact: true }).waitFor();
  assert.ok((await page.locator('.weekly-matrix .yes-no:disabled').count()) > 0);
  await shot('weekly');
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('mobile');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const mobile = await page.evaluate(() => {
      const fontSize = (selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize);
      const button = document.querySelector('.weekly-matrix .yes-no').getBoundingClientRect();
      const input = document.querySelector('.weekly-card-modal input:not([type="checkbox"])');
      const table = document.querySelector('.weekly-table-wrap');
      return {
        bodyText: fontSize('body'), tableText: fontSize('.weekly-matrix th'),
        inputText: parseFloat(getComputedStyle(input).fontSize),
        buttonWidth: button.width, buttonHeight: button.height,
        tableScrolls: table.scrollWidth > table.clientWidth,
        pageFits: document.documentElement.scrollWidth <= window.innerWidth + 2,
      };
    });
    assert.ok(mobile.pageFits && mobile.tableScrolls, JSON.stringify({ width, ...mobile }));
    assert.ok(mobile.bodyText >= 16 && mobile.inputText >= 16 && mobile.tableText >= 14, JSON.stringify(mobile));
    assert.ok(mobile.buttonWidth >= 44 && mobile.buttonHeight >= 44, JSON.stringify(mobile));
  }
  const kidsPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await kidsPage.goto(base);
  await kidsPage.locator('input[name=pcm]').fill('PCM0007');
  await kidsPage.locator('input[name=password]').fill(process.env.DEMO_PASSWORD);
  await kidsPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await kidsPage.getByRole('heading', { name: 'SkidiStat', exact: true, level: 1 }).waitFor();
  const kidsPath = kidsPage.locator('.stellipath-kids');
  await kidsPath.getByRole('heading', { name: 'StelliPath' }).waitFor();
  assert.deepEqual(await kidsPath.locator('[data-stage] b').allTextContents(), ['SbG', 'sP2S', 'AoS']);
  assert.equal(await kidsPath.locator('.stellipath-countdowns, time').count(), 0);
  assert.equal(await kidsPage.locator('.greet-panel, .date-picker').count(), 0);
  await kidsPage.close();
  const servantPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await servantPage.goto(base);
  await servantPage.locator('input[name=pcm]').fill('PCM0009');
  await servantPage.locator('input[name=password]').fill(process.env.DEMO_PASSWORD);
  await servantPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await servantPage.getByRole('heading', { name: 'StelliStat', exact: true, level: 1 }).waitFor();
  assert.equal(await servantPage.getByText('Ministry Tasks', { exact: true }).count(), 0);
  await servantPage.getByRole('navigation', { name: 'Church modules' })
    .getByRole('button', { name: 'StelliChurch', exact: true }).click();
  await servantPage.getByRole('heading', { name: 'StelliChurch', exact: true, level: 1 }).waitFor();
  assert.equal(await servantPage.getByRole('button', { name: 'StelliCareCheck', exact: true }).count(), 0);
  await servantPage.getByRole('navigation', { name: 'Church modules' })
    .getByRole('button', { name: 'StelliCare', exact: true }).click();
  await servantPage.getByRole('button', { name: 'StelliCareBoard', exact: true }).click();
  await servantPage.getByRole('heading', { name: 'StelliCareBoard', exact: true }).waitFor();
  await servantPage.getByRole('button', { name: 'StellAppoint', exact: true }).click();
  await servantPage.getByRole('heading', { name: 'StellAppoint', exact: true }).waitFor();
  assert.equal(await servantPage.getByText('Ministry Tasks', { exact: true }).count(), 0);
  await servantPage.getByRole('navigation', { name: 'StelliCare sections' })
    .getByRole('button', { name: 'StelliCareCheck', exact: true }).click();
  await servantPage.getByRole('heading', { name: 'StelliCareCheck', exact: true, level: 2 }).waitFor();
  await servantPage.getByRole('heading', { name: 'Sample Care Group', exact: true, level: 3 }).waitFor();
  assert.equal(await servantPage.getByText('Other Care Group', { exact: true }).count(), 0);
  const memberCheck = servantPage.locator('.care-review-member').filter({ hasText: 'PCM0003' });
  const memberSummary = memberCheck.locator('summary').first();
  assert.match(await memberSummary.innerText(), /\d\/5 submitted.*\d verified/s);
  const praiseReview = memberCheck.getByRole('heading', { name: 'iPraise', exact: true });
  assert.equal(await praiseReview.isVisible(), false);
  await memberSummary.click();
  await praiseReview.waitFor();
  assert.equal(await memberCheck.locator('.care-review-card').count(), 5);
  await memberSummary.click();
  assert.equal(await praiseReview.isVisible(), false);
  await servantPage.getByText('StelliLight schedule', { exact: true }).click();
  await servantPage.getByRole('rowheader', { name: 'iTithes', exact: true }).waitFor();
  await servantPage.close();
  assert.deepEqual(errors, []);
  console.log(
    'PASS browser sign-in, role visibility, Coach resources, weekly matrix, mobile overflow and runtime errors',
  );
} finally {
  await browser.close();
}
