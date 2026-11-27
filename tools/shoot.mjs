// Takes the dashboard's screenshots with a headless Chromium over the DevTools protocol (development
// only; main.ts never runs it). Usage:
//   node tools/shoot.mjs <browser.exe> <base-url> <out-dir> [quality]
// Each shot sets a 1200x1200 viewport at 1.2x (a 1440x1440 image), opens the page with a hash (the page reads its state from it),
// optionally runs a script (scroll, open a row), and saves a JPEG.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [browser, base, outDir, q = '68'] = process.argv.slice(2);
const SHOTS = [
  { file: '1-board.jpg', hash: '' },
  { file: '2-detail.jpg', hash: '#open=agni-finance' },
  { file: '3-filtered.jpg', hash: '#verdict=FARM&sort=ph&dir=-1&x=set-protocol', script: "document.querySelector('.controls').scrollIntoView()" },
  { file: '4-evidence.jpg', hash: '', script: "document.getElementById('evid').scrollIntoView(); window.scrollBy(0, -70)" },
];
// A 1200 CSS-pixel page drawn at 1.2 device pixels: a 1440 x 1440 image whose type stays legible when
// the judge's view scales it down.
const CSS = 1200;
const DPR = 1.2;

const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'radar-shot-'));
const proc = spawn(browser, [`--remote-debugging-port=${port}`, '--headless=new', '--hide-scrollbars', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page');
  } catch {}
}
if (!target) throw new Error('browser did not start');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) (pending.get(m.id)(m), pending.delete(m.id));
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });

await send('Emulation.setDeviceMetricsOverride', { width: CSS, height: CSS, deviceScaleFactor: DPR, mobile: false });
for (const s of SHOTS) {
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(200);
  await send('Page.navigate', { url: `${base}${s.hash}` });
  await sleep(2500);
  if (s.script) await send('Runtime.evaluate', { expression: s.script });
  await sleep(400);
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: Number(q) });
  const path = join(outDir, s.file);
  writeFileSync(path, Buffer.from(r.result.data, 'base64'));
  console.log(s.file, statSync(path).size, 'bytes');
}
ws.close();
proc.kill();
