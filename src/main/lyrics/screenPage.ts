/**
 * Página (HTML autônomo) que o bot transmite na tela: fundo escuro, título e artista no topo e a
 * linha cantada grande, com as vizinhas apagadas. O app a alimenta chamando window.setLyrics/setState.
 */
export const LYRICS_PAGE = /* html */ `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
html,body{width:1280px;height:720px;overflow:hidden;background:#0b0d12;color:#e8eaf0;font-family:"Segoe UI",system-ui,sans-serif}
header{position:absolute;left:64px;right:64px;top:40px;display:flex;flex-direction:column;gap:6px}
#title{font-size:34px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#artist{font-size:22px;color:#8b93a5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#stage{position:absolute;left:64px;right:64px;top:150px;bottom:90px;overflow:hidden;
  -webkit-mask-image:linear-gradient(transparent,#000 22%,#000 78%,transparent)}
#lines{position:absolute;left:0;right:0;top:50%;transition:transform .55s cubic-bezier(.22,.8,.3,1)}
.l{font-size:30px;line-height:1.25;padding:9px 0;color:#e8eaf0;opacity:0;transition:opacity .45s,font-size .45s,color .45s;font-weight:600}
.l.n1{opacity:.38} .l.n2{opacity:.16}
.l.cur{opacity:1;font-size:56px;color:#7ee0a8;font-weight:700}
#msg{position:absolute;left:64px;right:64px;top:50%;transform:translateY(-50%);text-align:center;font-size:40px;color:#8b93a5;display:none}
footer{position:absolute;left:64px;right:64px;bottom:34px;display:flex;justify-content:space-between;font-size:18px;color:#5c6478}
#bar{position:absolute;left:0;bottom:0;height:5px;background:#3ecf8e;width:0}
</style></head><body>
<header><div id="title"></div><div id="artist"></div></header>
<div id="stage"><div id="lines"></div></div><div id="msg"></div>
<footer><span id="note"></span><span id="time"></span></footer><div id="bar"></div>
<script>
let L=[], synced=true, pos=0, playing=false, at=performance.now(), dur=0, idx=-2, els=[];
const $=id=>document.getElementById(id), lines=$('lines');
function fmt(ms){const t=Math.max(0,Math.floor(ms/1000));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')}
window.setLyrics=function(v){
  $('title').textContent=v.title||''; $('artist').textContent=v.artist||'';
  L=v.lines||[]; synced=v.synced!==false; dur=v.durationMs||0; idx=-2;
  lines.innerHTML=''; els=L.map(l=>{const d=document.createElement('div');d.className='l';d.textContent=l.text||'♪';lines.appendChild(d);return d});
  const m=$('msg'); const text={loading:'Buscando a letra…',none:'Letra não encontrada',instrumental:'♪ Instrumental ♪'}[v.status];
  m.style.display=text?'block':'none'; m.textContent=text||''; $('stage').style.display=text?'none':'block';
  $('note').textContent=(v.status==='ready'&&!synced)?'Letra sem sincronia (aproximada)':'';
};
window.setState=function(s){pos=s.pos;playing=s.playing;at=performance.now();dur=s.durationMs||dur};
function frame(){
  const p=pos+(playing?performance.now()-at:0);
  let i=-1;for(let a=0,b=L.length-1;a<=b;){const m=(a+b)>>1;if(L[m].t<=p){i=m;a=m+1}else b=m-1}
  if(i!==idx&&els.length){
    idx=i;
    els.forEach((e,k)=>{const d=Math.abs(k-i);e.className='l'+(k===i?' cur':d===1?' n1':d===2?' n2':'')});
    const cur=els[Math.max(0,i)];
    if(cur) lines.style.transform='translateY('+(-(cur.offsetTop+cur.offsetHeight/2))+'px)';
  }
  $('time').textContent=dur?fmt(p)+' / '+fmt(dur):fmt(p);
  $('bar').style.width=dur?Math.min(100,p/dur*100)+'%':'0';
  requestAnimationFrame(frame);
}
frame();
</script></body></html>`
