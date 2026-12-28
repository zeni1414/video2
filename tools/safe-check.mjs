// 자막이 앱 버튼에 가리지 않는 안전선 안에 있는지 검사합니다. 벗어나면 실패(종료 코드 1)합니다.
// 쓰는 법: node tools/safe-check.mjs plans/오리의-한쪽-눈/captions
//   --self-test  일부러 벗어나게 만든 자막을 검사기가 잡아내는지 확인
//   --sheet      모든 자막을 안전선과 함께 한 장(check-sheet.jpg)으로 저장
// 크롬 위치가 다르면 환경 변수 CHROME_PATH에 적습니다. 글꼴을 받아야 하므로 인터넷이 필요합니다.
import {spawn} from 'node:child_process';
import {readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync} from 'node:fs';
import {join, resolve, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
const args = process.argv.slice(2), dir = args.find(a => !a.startsWith('--')), has = f => args.includes(f);
if (!dir || !existsSync(join(dir, 'index.html'))) { console.error('index.html이 든 자막 폴더를 적어 주세요.'); process.exit(2); }
const {설명, ...AREAS} = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'safe-areas.json'), 'utf8'));
const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(p => p && existsSync(p));
if (!chrome) { console.error('크롬을 찾지 못했습니다.'); process.exit(2); }

const prof = mkdtempSync(join(tmpdir(), 'safe-check-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--hide-scrollbars', 'about:blank'], {stdio: 'ignore'});
let code = 2;
try {
  let port; for (let i = 0; i < 80 && !port; i++) { await sleep(150); try { port = readFileSync(join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const wait = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)(d); wait.delete(d.id); } };
  const cdp = async (method, params = {}) => { const d = await new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({id, method, params})); }); if (d.error) throw Error(method + ': ' + d.error.message); return d.result; };
  const run = async (fn, ...a) => { const r = await cdp('Runtime.evaluate', {expression: `(${fn})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const open = async (file, w, h, hash = '') => { await cdp('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: false}); await cdp('Page.navigate', {url: pathToFileURL(resolve(dir, file)).href + hash}); await sleep(400); };
  await cdp('Page.enable');

  // 화면을 열고 글꼴까지 준비되었는지 확인
  const load = async () => {
    await open('index.html', 1080, 1920);
    const r = await run(async () => {
      for (let i = 0; i < 100 && !window.__timelines?.main; i++) await new Promise(r => setTimeout(r, 100));
      if (!window.__timelines?.main) return {err: '자막 움직임(타임라인)을 불러오지 못했습니다. 인터넷 연결을 확인하세요.'};
      const root = document.querySelector('[data-composition-id]'), fam = getComputedStyle(root).fontFamily.split(',')[0].replace(/["']/g, '');
      const got = await document.fonts.load(`${getComputedStyle(root).fontWeight} 66px "${fam}"`, root.textContent).catch(() => []); await document.fonts.ready;
      if (!got.length) return {err: `글꼴 "${fam}"을 불러오지 못했습니다. 다른 글꼴로 재면 결과가 틀리므로 멈춥니다.`};
      return {w: +root.dataset.width, h: +root.dataset.height, total: +root.dataset.duration, clips: [...document.querySelectorAll('.clip')].map(c => ({id: c.id, start: +c.dataset.start, len: +c.dataset.duration}))};
    });
    if (r.err) throw Error(r.err);
    if (r.w !== 1080 || r.h !== 1920) throw Error('이 검사기는 1080x1920 화면만 검사합니다.');
    return r;
  };

  // 1) 움직이는 동안의 위치: 0.05초마다 보이는 글자와 상자를 모두 잰다
  const sweep = info => run((info, AREAS) => {
    const tl = window.__timelines.main, times = [], bad = {}, seen = {}, room = {}, root = document.querySelector('[data-composition-id]');
    for (let t = 0; t < info.total; t += .05) times.push(+t.toFixed(3));
    const visible = el => { for (let e = el; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || +s.opacity < .02) return false; } return getComputedStyle(el).visibility !== 'hidden'; };
    const texts = []; for (let w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n; n = w.nextNode();) if (n.data.trim()) texts.push(n);
    const boxes = [...root.querySelectorAll('.card,.tag,.mark i,img,svg')];
    for (const t of times) {
      tl.time(t);
      const live = el => { const c = el.closest('.clip'); return visible(el) && (!c || (t >= +c.dataset.start && t < +c.dataset.start + +c.dataset.duration)); };
      const items = [];
      for (const n of texts) if (live(n.parentElement)) { const r = document.createRange(); r.selectNodeContents(n); items.push([n.parentElement, n.data.trim(), r.getBoundingClientRect(), true]); }
      for (const b of boxes) if (live(b)) items.push([b, b.className || b.tagName, b.getBoundingClientRect()]);
      for (const [el, what, r, isText] of items) {
        if (!r.width || !r.height) continue;
        const shot = el.closest('.clip')?.id || '화면 전체'; if (isText) seen[shot] = (seen[shot] || 0) + 1;
        const hit = (zone, edge, px) => { const k = shot + zone + edge, o = bad[k]; if (!o || px > o.px) bad[k] = {shot, zone, edge, px: Math.ceil(px), what, t}; };
        const card = isText && el.closest('.card,.tag')?.getBoundingClientRect();
        if (card && (r.left < card.left - 1 || r.right > card.right + 1)) hit('자막 상자', '옆', Math.max(card.left - r.left, r.right - card.right));
        for (const z in AREAS) {
          const B = AREAS[z].bands, d = {위: r.top - B[0][0], 아래: B.at(-1)[1] - r.bottom, 왼쪽: 1e9, 오른쪽: 1e9};
          for (const [a, b, l, x] of B) if (r.bottom > a && r.top < b) { d.왼쪽 = Math.min(d.왼쪽, r.left - l); d.오른쪽 = Math.min(d.오른쪽, x - r.right); }
          room[z] ??= {}; for (const e in d) { room[z][e] = Math.min(room[z][e] ?? 1e9, d[e]); if (d[e] < -.5) hit(AREAS[z].이름, e, -d[e]); }
        }
      }
    }
    return {n: times.length, bad: Object.values(bad), seen, room};
  }, info, AREAS);

  // 2) 실제로 그려진 점: 그림자와 테두리까지 포함해 안전선 밖에 찍힌 점을 센다
  const pixels = async info => {
    const res = []; await cdp('Emulation.setDefaultBackgroundColorOverride', {color: {r: 0, g: 0, b: 0, a: 0}});
    for (const c of info.clips) for (const t of [c.start + .3, c.start + c.len - .4]) {
      await run(t => { window.__timelines.main.time(t); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }, t);
      const {data} = await cdp('Page.captureScreenshot', {format: 'png', optimizeForSpeed: true});
      res.push({shot: c.id, t, ...await run(async (b64, AREAS) => {
        const bmp = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()), cv = new OffscreenCanvas(bmp.width, bmp.height), g = cv.getContext('2d'); g.drawImage(bmp, 0, 0);
        const d = g.getImageData(0, 0, bmp.width, bmp.height).data, out = {}; let drawn = 0;
        for (let y = 0; y < bmp.height; y++) { const ok = Object.entries(AREAS).map(([z, a]) => [z, a.bands.filter(b => y >= b[0] && y < b[1])]);
          for (let x = 0; x < bmp.width; x++) if (d[(y * bmp.width + x) * 4 + 3] > 8) { drawn++; for (const [z, bs] of ok) if (!bs.some(b => x >= b[2] && x < b[3])) out[z] = (out[z] || 0) + 1; } }
        return {drawn, out};
      }, data, AREAS)});
    }
    return res;
  };

  const inspect = async info => {
    const s = await sweep(info), p = await pixels(info), fails = s.bad.map(b => `${b.shot}: ${b.zone} ${b.edge.replace('쪽', '')}쪽으로 ${b.px}픽셀 벗어남 ("${b.what}", ${b.t}초)`);
    for (const c of info.clips) if (!s.seen[c.id]) fails.push(`${c.id}: 자막이 한 번도 보이지 않음`);
    for (const r of p) { if (!r.drawn) fails.push(`${r.shot}: ${r.t.toFixed(1)}초에 그려진 것이 없음`); for (const z in r.out) fails.push(`${r.shot}: ${AREAS[z].이름} 안전선 밖에 ${r.out[z]}점이 그려짐 (${r.t.toFixed(1)}초)`); }
    if (!info.clips.length) fails.push('검사할 자막이 없음');
    return {s, p, fails};
  };

  const info = await load();
  if (has('--self-test')) {
    const cases = {'오른쪽으로 밀기': '#cap-1{left:420px!important}', '아래로 내리기': '#cap-2{top:1150px!important}', '왼쪽으로 밀기': '#cap-3{left:20px!important}', '위로 올리기': '#cap-4{top:200px!important}', '글자 키우기': '#cap-3 p{font-size:110px!important}', '그림자만 삐져나오기': '#cap-5{filter:drop-shadow(500px 0 0 red)}', '숨기기': '#cap-6{display:none!important}'};
    let ok = 0; const clean = (await inspect(info)).fails.length === 0;
    for (const [name, css] of Object.entries(cases)) {
      await run(css => { document.getElementById('t')?.remove(); const s = document.createElement('style'); s.id = 't'; s.textContent = css; document.head.append(s); }, css);
      const only = +css.match(/cap-(\d+)/)[1], sub = {...info, clips: info.clips.filter(c => c.id === 'shot-' + only)}, f = (await inspect(sub)).fails.filter(x => x.startsWith('shot-' + only + ':'));
      if (f.length) ok++; console.log(`${f.length ? '잡아냄' : '놓침  '}  ${name}${f[0] ? ' → ' + f[0] : ''}`);
    }
    console.log(`고치지 않은 자막: ${clean ? '통과' : '실패'}`);
    code = ok === Object.keys(cases).length && clean ? 0 : 1; console.log(code ? '검사기에 문제가 있습니다.' : '검사기가 제대로 동작합니다.');
  } else {
    const {s, p, fails} = await inspect(info);
    console.log(`자막 ${info.clips.length}개를 ${s.n}개 시각에서 재고, 그려진 화면 ${p.length}장을 확인했습니다.`);
    for (const z in s.room) console.log(`${AREAS[z].이름}: 안전선까지 남은 거리 ${Object.entries(s.room[z]).map(([k, v]) => `${k} ${Math.floor(v)}`).join(', ')} 픽셀`);
    if (fails.length) console.log('\n벗어난 곳\n- ' + fails.join('\n- '));
    if (has('--sheet') && existsSync(join(dir, 'preview.html'))) {
      await cdp('Emulation.setDefaultBackgroundColorOverride'); await open('preview.html', 1720, 1060, '#sheet');
      await run(async () => { for (let i = 0; i < 150 && !window.sheetReady; i++) await new Promise(r => setTimeout(r, 100)); if (!window.sheetReady) throw Error('점검표를 만들지 못했습니다.'); });
      writeFileSync(join(dir, 'check-sheet.jpg'), Buffer.from((await cdp('Page.captureScreenshot', {format: 'jpeg', quality: 90})).data, 'base64')); console.log('점검표를 저장했습니다: check-sheet.jpg');
    }
    code = fails.length ? 1 : 0; console.log(code ? '\n결과: 실패' : '\n결과: 통과');
  }
} catch (e) { console.error('검사를 끝내지 못했습니다: ' + e.message); code = 2; }
finally { const gone = new Promise(r => proc.once('exit', r)); proc.kill(); await Promise.race([gone, sleep(3000)]); try { rmSync(prof, {recursive: true, force: true, maxRetries: 8, retryDelay: 200}); } catch {} }
process.exit(code);
