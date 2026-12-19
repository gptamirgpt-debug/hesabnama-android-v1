import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
if (!scripts.length) throw new Error('No inline JavaScript found in web/index.html');
for (let index = 0; index < scripts.length; index += 1) {
  new vm.Script(scripts[index][1], { filename: `web/index.html:inline-script-${index + 1}` });
}

const required = [
  'حساب‌نما',
  'مدیریت ساده و هوشمند امور مالی',
  'گروه نرم‌افزاری امیر',
  'home-date-jalali',
  'home-date-gregorian',
  'ghesty_prototype_v1_real',
  'ghesty_prototype_v1_sandbox'
];
for (const token of required) {
  if (!html.includes(token)) throw new Error(`Required app feature/text missing: ${token}`);
}
console.log(`HTML check passed: ${scripts.length} inline script(s), ${required.length} required markers.`);
