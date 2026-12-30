/** Tela da rádio (1280x720) transmitida no compartilhamento. Atualizada por window.setRadio(dados). */
export const RADIO_PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1280px;height:720px;overflow:hidden;background:#0c0e14;color:#f4f5f8;font-family:"Segoe UI",system-ui,sans-serif}
#bg{position:absolute;inset:-60px;background-size:cover;background-position:center;filter:blur(48px) brightness(.32) saturate(1.3)}
.top{position:absolute;left:64px;right:64px;top:40px;display:flex;justify-content:space-between;align-items:center}
.station{font-size:30px;font-weight:600}
.live{display:flex;align-items:center;gap:10px;font-size:18px;letter-spacing:3px;font-weight:700}
.dot{width:12px;height:12px;border-radius:50%;background:#ff4757;animation:blink 1.4s infinite}
.paused .dot{background:#8a90a0;animation:none}
@keyframes blink{50%{opacity:.25}}
#clock{font-size:26px;font-variant-numeric:tabular-nums;color:#c6cad6;margin-left:28px;letter-spacing:0}
.main{position:absolute;left:64px;right:64px;top:128px;display:flex;gap:52px;align-items:center;height:400px}
#cover{width:400px;height:400px;flex:none;border-radius:20px;background:linear-gradient(135deg,#3847a8,#8b3fa8);box-shadow:0 30px 80px rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-size:150px;overflow:hidden}
#cover img{width:100%;height:100%;object-fit:cover}
.info{flex:1;min-width:0}
.label{font-size:17px;letter-spacing:4px;color:#aab0c0;font-weight:600}
#title{font-size:62px;line-height:1.2;padding-bottom:4px;font-weight:700;margin:14px 0 12px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
#artist{font-size:36px;color:#dde0ea;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#album{font-size:22px;color:#9aa0b2;margin-top:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eq{display:flex;gap:7px;align-items:flex-end;height:54px;margin-top:34px}
.eq i{width:12px;height:100%;border-radius:4px;background:linear-gradient(#7aa2ff,#b06bff);transform-origin:bottom;animation:eq 1.1s ease-in-out infinite}
.paused .eq i{animation-play-state:paused}
@keyframes eq{0%,100%{transform:scaleY(.18)}50%{transform:scaleY(1)}}
.history{position:absolute;left:64px;right:64px;bottom:34px;border-top:1px solid rgba(255,255,255,.14);padding-top:18px}
#recent{display:flex;gap:28px;margin-top:12px}
.item{flex:1;min-width:0;font-size:18px;color:#aab0c0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.item b{display:block;color:#eceef4;font-weight:600;overflow:hidden;text-overflow:ellipsis}
</style></head><body>
<div id="bg"></div>
<div class="top"><div class="station" id="station"></div><div class="live"><span class="dot"></span><span id="state">AO VIVO</span><span id="clock"></span></div></div>
<div class="main"><div id="cover">♪</div><div class="info"><div class="label">TOCANDO AGORA</div><div id="title"></div><div id="artist"></div><div id="album"></div><div class="eq" id="eq"></div></div></div>
<div class="history"><div class="label">TOCARAM ANTES</div><div id="recent"></div></div>
<script>
const $=(id)=>document.getElementById(id)
for(let i=0;i<18;i++){const b=document.createElement('i');b.style.animationDelay=(-(i*37%110)/100)+'s';b.style.animationDuration=(0.8+(i*53%60)/100)+'s';$('eq').appendChild(b)}
const tick=()=>$('clock').textContent=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})
tick();setInterval(tick,5000)
let coverUrl=''
window.setRadio=(d)=>{
  document.body.classList.toggle('paused',!!d.paused)
  $('state').textContent=d.paused?'PAUSADA':'AO VIVO'
  $('station').textContent=d.station||''
  const s=d.song
  $('title').textContent=s?s.title:(d.station||'Rádio')
  $('artist').textContent=s?s.artist:'A rádio não informou a música'
  $('album').textContent=s?[s.album,s.year].filter(Boolean).join(' · '):''
  const url=(s&&s.cover)||''
  if(url!==coverUrl){
    coverUrl=url
    $('cover').textContent='♪'
    $('bg').style.backgroundImage=url?'url('+JSON.stringify(url)+')':'linear-gradient(135deg,#1b2450,#3a1c4a)'
    if(url){const img=new Image();img.onload=()=>{if(coverUrl===url){$('cover').textContent='';$('cover').appendChild(img)}};img.src=url}
  }
  const list=$('recent');list.textContent=''
  for(const h of (d.recent||[])){
    const el=document.createElement('div');el.className='item'
    const t=document.createElement('b');t.textContent=h.title
    el.append(t,document.createTextNode(h.artist));list.appendChild(el)
  }
  if(!(d.recent||[]).length)list.textContent='—'
}
$('bg').style.backgroundImage='linear-gradient(135deg,#1b2450,#3a1c4a)'
</script></body></html>`
