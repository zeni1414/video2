// 기획서(plan.html)의 자막으로 HyperFrames 자막 화면을 만듭니다.
// 쓰는 법: node tools/caption-build.mjs plans/오리의-한쪽-눈
import {readFileSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const dir = process.argv[2];
if (!dir) { console.error('기획서 폴더를 적어 주세요. 예: node tools/caption-build.mjs plans/오리의-한쪽-눈'); process.exit(2); }
const out = join(dir, 'captions');
const plan = JSON.parse(readFileSync(join(dir, 'plan.html'), 'utf8').match(/id="plan">([\s\S]*?)<\/script>/)[1]);
const conf = JSON.parse(readFileSync(join(out, 'captions.json'), 'utf8'));
const areas = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'safe-areas.json'), 'utf8');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const bad = []; let t = 0;
const caps = plan['장면'].flatMap(s => s['샷']).map(s => {
  const n = s['번호'], len = s['길이'], lines = (s['자막'] || '').split('\n'), label = s['화면 글자'] || '';
  if (lines.length > 2) bad.push(`${n}번: 자막이 두 줄을 넘습니다`);
  for (const l of lines) if ([...l].length > 15) bad.push(`${n}번: "${l}" 줄이 15자를 넘습니다`);
  if ([...lines.join('')].length + [...label].length > len * 12) bad.push(`${n}번: 글자가 1초에 12자를 넘습니다`);
  const marks = conf['강조'][n] || [];
  for (const [w] of marks) if (!lines.some(l => l.includes(w))) bad.push(`${n}번: 강조할 말 "${w}"가 자막에 없습니다`);
  const c = {n, start: t, len, lines, label, marks}; t += len; return c;
}).filter(c => c.lines[0]);
if (bad.length) { console.error('자막을 만들지 않았습니다.\n- ' + bad.join('\n- ')); process.exit(1); }

const paint = (line, marks) => {
  let h = esc(line);
  for (const [w, color] of marks) h = h.replace(esc(w), `<span class="mark ${color === '파랑' ? 'sleep' : 'wake'}"><i></i><b>${esc(w)}</b></span>`);
  return h;
};
const blocks = caps.map(c => `
      <section id="shot-${c.n}" class="clip" data-start="${c.start}" data-duration="${c.len}" data-track-index="1">
        <div class="cap${(conf['크게'] || []).includes(c.n) ? ' big' : ''}" id="cap-${c.n}">
          <div class="card"><div class="paper">${c.lines.map(l => `<p>${paint(l, c.marks)}</p>`).join('')}</div></div>${c.label ? `
          <div class="tag"><span>${esc(c.label)}</span></div>` : ''}
        </div>
      </section>`).join('');

writeFileSync(join(out, 'index.html'), `<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <title>자막: ${esc(plan['제목'])}</title>
    <!-- tools/caption-build.mjs가 만든 파일입니다. 문구는 plan.html, 강조는 captions.json에서 고칩니다. -->
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      @font-face { font-family: "Heejoy"; src: url("assets/HEEJOY-ExtraBold.woff2") format("woff2"); font-weight: 800; font-display: block; }
      html, body { margin: 0; background: transparent; }
      #root { position: relative; width: 1080px; height: 1920px; overflow: hidden; font-family: "Heejoy", sans-serif; font-weight: 800; }
      .clip { position: absolute; inset: 0; }
      /* 상단에서 세 앱의 안전선이 모두 겹치는 자리: 가로 120~888, 위 288 */
      .cap { position: absolute; left: 136px; top: 302px; width: 740px; display: flex; flex-direction: column; align-items: flex-start; visibility: hidden; }
      .card, .tag { --s: 10px; clip-path: polygon(var(--s) 0, calc(100% - var(--s)) 0, calc(100% - var(--s)) var(--s), 100% var(--s), 100% calc(100% - var(--s)), calc(100% - var(--s)) calc(100% - var(--s)), calc(100% - var(--s)) 100%, var(--s) 100%, var(--s) calc(100% - var(--s)), 0 calc(100% - var(--s)), 0 var(--s), var(--s) var(--s)); }
      .card { background: #2b211a; padding: 8px 8px 16px; }
      .paper { background: #fff6dc; border-left: 16px solid #e2703a; padding: 18px 26px 20px 22px; }
      p { margin: 0; font-size: 72px; line-height: 90px; color: #2b211a; white-space: nowrap; }
      .big p { font-size: 146px; line-height: 166px; }
      .tag { background: #14585a; color: #fff; font-size: 54px; line-height: 62px; padding: 10px 26px 12px; margin: -8px 0 0 26px; z-index: 1; }
      .mark { position: relative; display: inline-block; }
      .mark i { position: absolute; left: -5px; right: -5px; top: 10%; bottom: 6%; transform-origin: left center; }
      .mark b { position: relative; font-weight: inherit; }
      .wake i { background: #ffc93c; }
      .sleep i { background: #8fc6ff; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${t}" data-width="1080" data-height="1920">${blocks}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      document.querySelectorAll(".clip").forEach((clip) => {
        const cap = clip.querySelector(".cap"), start = +clip.dataset.start, end = start + +clip.dataset.duration;
        tl.set(cap, { visibility: "visible" }, start + 0.1);
        tl.fromTo(cap, { y: 36, opacity: 0 }, { y: 0, opacity: 1, duration: 0.28, ease: "back.out(1.6)" }, start + 0.1);
        clip.querySelectorAll(".mark i").forEach((m, i) => {
          tl.fromTo(m, { scaleX: 0 }, { scaleX: 1, duration: 0.3, ease: "steps(6)" }, start + 0.55 + i * 0.5);
        });
        tl.to(cap, { opacity: 0, duration: 0.12, ease: "power2.in" }, end - 0.14);
        tl.set(cap, { opacity: 0, visibility: "hidden" }, end - 0.02);
      });
      window.__timelines = window.__timelines || {};
      window.__timelines.main = tl;
      // 미리보기 페이지(preview.html)가 시각을 알려 줄 때만 쓰입니다.
      window.addEventListener("message", (e) => { if (e.data && typeof e.data.seek === "number") tl.time(e.data.seek); });
    </script>
  </body>
</html>
`);

const info = JSON.stringify({total: t, bg: conf['임시 배경'] || {}, areas: JSON.parse(areas), shots: caps.map(c => ({n: c.n, start: c.start, len: c.len}))}).replace(/</g, '\\u003c');
writeFileSync(join(out, 'preview.html'), `<!doctype html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>자막 미리보기</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#20302f;color:#fff6dc;font:16px/1.5 "Malgun Gothic",sans-serif}
main{display:flex;flex-direction:column;align-items:center;gap:12px;padding:14px;min-height:100vh}
.stage{position:relative;overflow:hidden;background:#111 center/cover}.stage>*{position:absolute;left:0;top:0;width:1080px;height:1920px;transform-origin:0 0;border:0}
iframe{pointer-events:none;background:transparent;color-scheme:normal}.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center;max-width:560px}
button{font:inherit;padding:6px 12px;border:2px solid #fff6dc;background:none;color:inherit;cursor:pointer}button.on{background:#ffc93c;color:#2b211a;border-color:#ffc93c}
button:focus-visible,input:focus-visible{outline:3px solid #8fc6ff}input{width:min(420px,90vw)}small{opacity:.85}
.sheet{display:grid;grid-template-columns:repeat(6,270px);gap:14px;padding:14px;width:max-content}.sheet figure{margin:0}.sheet figcaption{font-size:18px;padding-bottom:4px}
</style></head><body><script type="application/json" id="info">${info}</script><script>
const I=JSON.parse(document.getElementById('info').textContent),COL={shorts:'#ff4d4d',reels:'#ff8ad8',tiktok:'#5ff2ff'},NS='http://www.w3.org/2000/svg';
function lines(){const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 1080 1920');
 for(const k in COL){const b=I.areas[k].bands,p=document.createElementNS(NS,'path');let d='M'+b[0][2]+' '+b[0][0];
  for(const r of b)d+='L'+r[3]+' '+r[0]+'L'+r[3]+' '+r[1];for(const r of [...b].reverse())d+='L'+r[2]+' '+r[1]+'L'+r[2]+' '+r[0];
  p.setAttribute('d',d+'Z');p.setAttribute('fill','none');p.setAttribute('stroke',COL[k]);p.setAttribute('stroke-width',5);p.setAttribute('stroke-dasharray','22 12');s.append(p)}return s}
function stage(w){const d=document.createElement('div'),f=document.createElement('iframe'),g=lines(),k=w/1080;d.className='stage';d.style.width=w+'px';d.style.height=w*16/9+'px';f.src='index.html';f.title='자막';
 f.style.transform=g.style.transform='scale('+k+')';d.append(f,g);
 return{d,f,g,seek(t){f.contentWindow.postMessage({seek:t},'*');const s=I.shots.findLast(s=>s.start<=t)||I.shots[0];d.style.backgroundImage=I.bg[s.n]?'url(assets/'+I.bg[s.n]+')':'none';return s}}}
if(location.hash==='#sheet'){const m=document.createElement('div');m.className='sheet';document.body.append(m);let left=I.shots.length;
 for(const s of I.shots){const v=stage(270),c=document.createElement('figure'),h=document.createElement('figcaption');h.textContent=s.n+'번';c.append(h,v.d);m.append(c);v.f.onload=()=>{v.seek(s.start+s.len-.5);if(!--left)setTimeout(()=>window.sheetReady=true,800)}}
}else{const m=document.createElement('main');document.body.append(m);const v=stage(Math.max(200,Math.min(innerWidth-28,(innerHeight-190)*9/16,480)));m.append(v.d);
 const B=(t,f)=>{const b=document.createElement('button');b.textContent=t;b.onclick=()=>f(b);return b},r=document.createElement('input');r.type='range';r.max=I.total;r.step=.01;r.value=0;r.setAttribute('aria-label','재생 위치');
 const say=document.createElement('small'),bar=document.createElement('div');bar.className='bar';let t=0,on=false,last=0;
 const show=()=>{const s=v.seek(t);r.value=t;say.textContent=s.n+'번 샷 · '+t.toFixed(1)+'초 / '+I.total+'초'};
 const play=B('재생',b=>{on=!on;if(t>=I.total)t=0;b.textContent=on?'멈춤':'재생';last=performance.now();if(on)requestAnimationFrame(go)});
 function go(n){if(!on)return;t+=(n-last)/1000;last=n;if(t>=I.total){t=I.total;on=false;play.textContent='재생'}show();if(on)requestAnimationFrame(go)}
 const jump=d=>{const i=I.shots.findLastIndex(s=>s.start<=t),s=I.shots[Math.max(0,Math.min(I.shots.length-1,i+d))];t=s.start+Math.min(1.4,s.len-.3);show()};
 const safe=B('안전선',b=>{const o=b.classList.toggle('on');v.g.style.display=o?'':'none'});safe.className='on';
 bar.append(B('이전 샷',()=>jump(-1)),play,B('다음 샷',()=>jump(1)),safe);r.oninput=()=>{t=+r.value;show()};
 const note=document.createElement('small');note.textContent='뒤 그림은 읽기 확인용 임시 배경이며 실제 샷이 아닙니다. 점선: 빨강 쇼츠, 분홍 릴스, 하늘 틱톡';
 m.append(r,say,bar,note);v.f.onload=()=>{t=1.4;show()}}
</script></body></html>
`);
console.log(`자막 ${caps.length}개, ${t}초를 만들었습니다: ${out}`);
