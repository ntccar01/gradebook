#!/usr/bin/env node
// 建置腳本：把 src/ 合併成單一 index.html（教師只需要這一個檔案，離線即可使用）。
// 用法：node build.js            → 產生 index.html
//       node build.js --out x.html
// 只用 Node 內建模組，不需 npm install。
const fs = require('fs');
const path = require('path');

const root = __dirname;
const src = (...p) => path.join(root, 'src', ...p);
const outIdx = process.argv.indexOf('--out');
const outFile = path.resolve(root, outIdx > 0 ? process.argv[outIdx + 1] : 'index.html');

const order = fs.readFileSync(src('js', '_order.txt'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
const css = ['style.css', 'extra.css'].map(f => fs.readFileSync(src('css', f), 'utf8')).join('');
const extraHtml = fs.readFileSync(src('html', 'extra.html'), 'utf8');
const js = order.map(f => fs.readFileSync(src('js', f), 'utf8')).join('');
const tpl = fs.readFileSync(src('template.html'), 'utf8');

if (!['@@CSS@@\n', '@@JS@@\n', '@@HTML_EXTRA@@\n'].every(m => tpl.includes(m))) throw new Error('template.html 缺少 @@CSS@@ / @@JS@@ / @@HTML_EXTRA@@ 標記');
const html = tpl.replace('@@CSS@@\n', () => css).replace('@@HTML_EXTRA@@\n', () => extraHtml).replace('@@JS@@\n', () => js);
fs.writeFileSync(outFile, html);
console.log(`built ${path.relative(root, outFile)}  (${Buffer.byteLength(html)} bytes, ${order.length} js modules)`);
