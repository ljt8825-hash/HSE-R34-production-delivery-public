'use strict';
const { chromium } = require('G:/hse-dashboard/安全看板vben/node_modules/.pnpm/playwright-core@1.61.1/node_modules/playwright-core');
const BASE='http://127.0.0.1:5174';
if(!process.env.HSE_TEST_ADMIN_PASSWORD) throw new Error('HSE_TEST_ADMIN_PASSWORD must be set at runtime');
const TEST_ADMIN_USERNAME=process.env.HSE_TEST_ADMIN_USERNAME||'sprint10_admin';
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const ctx=await browser.newContext({viewport:{width:1440,height:900}});
 const page=await ctx.newPage(); page.setDefaultTimeout(10000);
 page.on('response', async r=>{ if(r.url().includes('selector')){ try{ console.log('RESP',r.status(),(await r.text()).slice(0,500)); }catch(e){console.log('RESPERR',e.message)} }});
 await page.goto(`${BASE}/#/auth/login`); await page.waitForSelector('input[name="username"]');
 await page.fill('input[name="username"]',TEST_ADMIN_USERNAME); await page.fill('input[name="password"]',process.env.HSE_TEST_ADMIN_PASSWORD);
 await page.waitForTimeout(500);
 for(let i=0;i<5;i++){ const box=await page.locator('[name="captcha-action"]').boundingBox(); const p=await page.locator('[name="captcha"]').boundingBox(); await page.mouse.move(box.x+box.width/2,box.y+box.height/2); await page.mouse.down(); await page.waitForTimeout(250); await page.mouse.move(p.x+p.width+30,box.y+box.height/2,{steps:45}); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(800); if((await page.locator('body').innerText()).includes('验证通过')) break; }
 await page.locator('button:has-text("登录")').first().click(); await page.waitForFunction(()=>!location.hash.includes('/auth/login')); await page.waitForTimeout(2000);
 await page.goto(`${BASE}/#/accidents`); await page.waitForTimeout(1500);
 await page.locator('button:has-text("新增事故")').first().click(); await page.waitForTimeout(1500);
 const reporterItem=page.locator('.ant-modal-content:visible .ant-form-item').filter({hasText:'报告人'}).first();
 console.log('HTML', (await reporterItem.innerHTML()).slice(0,600));
 await reporterItem.locator('.ant-select-selector, .ant-select').first().click(); await page.waitForTimeout(1200);
 console.log('DROPDOWNS', await page.locator('.ant-select-dropdown').count());
 for(let i=0;i<await page.locator('.ant-select-dropdown').count();i++){ const d=page.locator('.ant-select-dropdown').nth(i); console.log('DD',i,await d.getAttribute('class'),(await d.innerText().catch(()=>'' )).slice(0,200)); }
 console.log('OPTIONS', await page.locator('.ant-select-item-option').count());
 await page.screenshot({path:'F:/hse-sprint10/evidence-fix03/diag2-reporter-open.png',fullPage:true});
 await browser.close();
})();
