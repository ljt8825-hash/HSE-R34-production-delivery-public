'use strict';
const H = require('../../e2e-shared/pcfe-e2e-helper.cjs');
(async () => {
  const { browser, ctx, page } = await H.launch();
  try {
    const url = await H.login(page);
    console.log('LOGIN_OK url=', url);
    await H.shot(page, 'F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/screenshots/00-login.png');
    const menus = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('a[href], .n-menu-item-content, [role="menuitem"]'));
      return links.slice(0, 120).map((el) => ({
        href: el.getAttribute('href') || '',
        text: (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40),
      })).filter((x) => x.text);
    });
    console.log('MENU_COUNT', menus.length);
    require('node:fs').writeFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-c/logs/menu.json', JSON.stringify({ url, menus }, null, 2));
    for (const m of menus.slice(0, 60)) console.log(`  ${m.href}  ${m.text}`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
