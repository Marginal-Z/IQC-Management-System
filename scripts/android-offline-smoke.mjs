import {chromium} from 'playwright';
const browser=await chromium.connectOverCDP('http://127.0.0.1:9223');const page=browser.contexts()[0].pages()[0];
await page.getByRole('heading',{name:'收料',exact:true}).waitFor({timeout:45000});await page.getByRole('button',{name:'手动录入',exact:true}).click();
const materials=await page.getByLabel(/物料 \*/).locator('option').count();if(materials<2)throw Error('Offline catalog unavailable');
await page.getByLabel(/物料 \*/).selectOption({index:1});await page.getByLabel(/批次/).fill('ANDROID-OFFLINE-'+Date.now());await page.getByLabel(/数量/).fill('7');await page.getByRole('button',{name:'提交送检',exact:true}).click();await page.getByRole('heading',{name:'待同步收料',exact:true}).waitFor({timeout:15000});
await page.screenshot({path:'test-results/screenshots/android-offline-reopen.png',fullPage:true});console.log('Cold app start without server restored the account, catalog and receiving UI; receipt queued locally.');await browser.close();
