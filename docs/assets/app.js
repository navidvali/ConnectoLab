
(function(){
"use strict";
const D = JSON.parse(window.flyLabData.join(''));
delete window.flyLabData;
const N = D.n, META = D.meta;
function dec(s,T){const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return new T(u.buffer);}
const pos = dec(D.pos,Float32Array), counts = dec(D.counts,Uint32Array);
const st = dec(D.spk_t,Float32Array), si = dec(D.spk_i,Uint32Array), M = st.length;
const modes = {}, modeList = D.modes.slice();
modeList.forEach(m=>{m.codes=dec(m.codes,Uint16Array); modes[m.key]=m;});
D.pos=null;D.counts=null;D.spk_t=null;D.spk_i=null;
let maxCount = 0; for(let i=0;i<N;i++) if(counts[i]>maxCount) maxCount=counts[i];
modeList.push({key:'activity',label:'Saved experiment spike count',names:[],codes:null});

const $ = id => document.getElementById(id);
const cv = $('c');
const gl = cv.getContext('webgl',{antialias:false,alpha:false}) || cv.getContext('experimental-webgl');
const software = gl ? null : new CanvasBrain(cv,N);
let visualRevision=0;

// ---------------------------------------------------------------- GL program
function sh(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s;}
const prog = gl && gl.createProgram(), A={}, U={};
if(gl){
gl.attachShader(prog, sh(gl.VERTEX_SHADER,`
attribute vec3 a_pos; attribute vec3 a_col; attribute float a_glow; attribute float a_sel;
uniform mat4 u_mvp; uniform float u_size; uniform float u_scale; uniform float u_base; uniform float u_hasSel; uniform float u_flashes; uniform vec3 u_flip;
varying vec4 v_col;
void main(){
  vec4 p = u_mvp * vec4(a_pos * u_flip,1.0);
  gl_Position = p;
  float sel = (u_hasSel > 0.5) ? ((a_sel > 0.5) ? 1.0 : 0.05) : 1.0;
  float g = clamp(abs(a_glow), 0.0, 1.0) * u_flashes;
  vec3 flash = a_glow < 0.0 ? vec3(1.0,.61,.23) : vec3(.27,1.0,.87);
  float boost = (u_hasSel > 0.5 && a_sel > 0.5) ? 1.7 : 1.0;
  gl_PointSize = clamp(u_size * u_scale / max(p.w, 0.05) * boost + 4.8 * g, 1.0, 48.0);
  v_col = u_flashes > .5 ? vec4(flash,min(1.0,g*1.2)*sel) : vec4(a_col*.72,u_base*sel);
  if (u_flashes > .5 && g*sel < .065) gl_Position = vec4(2.,2.,2.,1.);
}`));
gl.attachShader(prog, sh(gl.FRAGMENT_SHADER,`
precision mediump float; varying vec4 v_col;
void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c); if(d > 0.25) discard;
  float f = (1.0-smoothstep(0.01, 0.25, d)); gl_FragColor = vec4(v_col.rgb, v_col.a * f); }`));
gl.linkProgram(prog);
if(!gl.getProgramParameter(prog,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
for(const name of ['pos','col','glow','sel'])A[name]=gl.getAttribLocation(prog,'a_'+name);
for(const name of ['u_mvp','u_size','u_scale','u_base','u_hasSel','u_flashes','u_flip'])U[name]=gl.getUniformLocation(prog,name);
}
function mkbuf(data,usage){
  if(!gl)return null;
  const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,usage);return b;
}
const colArr = new Float32Array(N*3), glowArr = new Float32Array(N), selArr = new Float32Array(N);
const posBuf = mkbuf(pos,gl?.STATIC_DRAW), colBuf = mkbuf(colArr,gl?.DYNAMIC_DRAW),
      glowBuf = mkbuf(glowArr,gl?.DYNAMIC_DRAW), selBuf = mkbuf(selArr,gl?.DYNAMIC_DRAW);

// ---------------------------------------------------------------- matrices (column-major)
function mul(a,b){const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;}
function persp(fov,asp,n,f){const t=1/Math.tan(fov/2);return new Float32Array([t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]);}
function lookAt(e,c,u){let zx=e[0]-c[0],zy=e[1]-c[1],zz=e[2]-c[2],l=Math.hypot(zx,zy,zz);zx/=l;zy/=l;zz/=l;
  let xx=u[1]*zz-u[2]*zy,xy=u[2]*zx-u[0]*zz,xz=u[0]*zy-u[1]*zx;l=Math.hypot(xx,xy,xz);xx/=l;xy/=l;xz/=l;
  const yx=zy*xz-zz*xy,yy=zz*xx-zx*xz,yz=zx*xy-zy*xx;
  return new Float32Array([xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0, -(xx*e[0]+xy*e[1]+xz*e[2]),-(yx*e[0]+yy*e[1]+yz*e[2]),-(zx*e[0]+zy*e[1]+zz*e[2]),1]);}

// ---------------------------------------------------------------- camera
const FOV = 45*Math.PI/180;
const cam0 = {yaw:0.42,pitch:0.20,dist:2.68,tx:0,ty:0,tz:0};
let cam = Object.assign({},cam0), auto = false;
function mvp(){const cp=Math.cos(cam.pitch);
  const e=[cam.tx+cam.dist*cp*Math.sin(cam.yaw), cam.ty+cam.dist*Math.sin(cam.pitch), cam.tz+cam.dist*cp*Math.cos(cam.yaw)];
  return mul(persp(FOV,cv.width/cv.height,0.05,60), lookAt(e,[cam.tx,cam.ty,cam.tz],[0,1,0]));}
let drag=null;
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,pan:(e.button===2||e.shiftKey)};cv.classList.add('drag');tt.style.display='none';});
cv.addEventListener('pointerup',e=>{drag=null;cv.classList.remove('drag');});
cv.addEventListener('pointermove',e=>{
  if(drag){const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
    if(drag.pan){const s=cam.dist*0.0016,sy=Math.sin(cam.yaw),cy=Math.cos(cam.yaw),sp=Math.sin(cam.pitch),cp=Math.cos(cam.pitch);
      cam.tx-=cy*dx*s; cam.tz+=sy*dx*s; cam.tx+=-sp*sy*dy*s; cam.ty+=cp*dy*s; cam.tz+=-sp*cy*dy*s;}
    else{cam.yaw-=dx*0.005;cam.pitch=Math.max(-1.5,Math.min(1.5,cam.pitch+dy*0.005));}
  } else { mouse.x=e.clientX; mouse.y=e.clientY; mouse.dirty=true; }
});
cv.addEventListener('pointerleave',()=>{tt.style.display='none';mouse.dirty=false;});
cv.addEventListener('wheel',e=>{e.preventDefault();cam.dist=Math.max(0.3,Math.min(12,cam.dist*Math.exp(e.deltaY*0.0012)));},{passive:false});
const mouse={x:0,y:0,dirty:false};

// ---------------------------------------------------------------- colours
function hsl(h,s,l){h/=360;const f=n=>{const k=(n+h*12)%12,a=s*Math.min(l,1-l);return l-a*Math.max(-1,Math.min(k-3,Math.min(9-k,1)));};return [f(0),f(8),f(4)];}
const FIXED={
  neurotransmitter:{ACh:[0.23,0.44,0.83],GABA:[0.84,0.27,0.24],Glut:[0.91,0.58,0.23]},
  role:{'other':[0.30,0.35,0.46],'driven':[1,0.85,0.25],'direct targets':[0.2,0.85,0.95]}};
const GREY=[0.5,0.52,0.58];
function palette(m){const f=FIXED[m.key]||{};return m.names.map((n,i)=>f[n]||(FIXED[m.key]?GREY:hsl((i*137.508)%360,0.72,0.62)));}
function ramp(t){const S=[[0.20,0.28,0.90],[0.70,0.20,0.80],[1.0,0.55,0.20],[1.0,0.95,0.50]];
  const x=Math.min(0.9999,Math.max(0,t))*3,i=Math.floor(x),f=x-i;return S[i].map((v,k)=>v+(S[i+1][k]-v)*f);}
let curMode = 'cell_type';
function setMode(key){
  curMode=key;
  if(key==='activity'){
    const lm=Math.log1p(maxCount)||1;
    for(let i=0;i<N;i++){const c=counts[i];const col=c>0?ramp(Math.log1p(c)/lm):[0.12,0.14,0.22];colArr[i*3]=col[0];colArr[i*3+1]=col[1];colArr[i*3+2]=col[2];}
  } else {
    const m=modes[key],pal=palette(m);
    for(let i=0;i<N;i++){const c=pal[m.codes[i]]||GREY;colArr[i*3]=c[0];colArr[i*3+1]=c[1];colArr[i*3+2]=c[2];}
  }
  visualRevision++;
  if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,colBuf);gl.bufferData(gl.ARRAY_BUFFER,colArr,gl.DYNAMIC_DRAW);}
  buildLegend();
}
function buildLegend(){
  const L=$('legend');L.innerHTML='';
  if(curMode==='activity'){L.innerHTML='<div style="display:block">Spikes per neuron, log scale (grey = silent)</div><div id="grad"></div><div style="display:flex;justify-content:space-between;color:#7d8aa3"><span>1</span><span>'+maxCount+'</span></div>';return;}
  const m=modes[curMode],pal=palette(m),cnt=new Float64Array(m.names.length);
  for(let i=0;i<N;i++)cnt[m.codes[i]]++;
  const order=[...cnt.keys()].sort((a,b)=>cnt[b]-cnt[a]).slice(0,14);
  order.forEach(k=>{const c=pal[k].map(v=>Math.round(v*255));const d=document.createElement('div');
    d.innerHTML='<i style="background:rgb('+c+')"></i><span>'+esc(m.names[k])+'</span><span class="n">'+cnt[k].toLocaleString()+'</span>';L.appendChild(d);});
  if(m.names.length>14){const d=document.createElement('div');d.style.color='#7d8aa3';d.textContent='+ '+(m.names.length-14)+' more';L.appendChild(d);}
}
function esc(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}

// ---------------------------------------------------------------- search / highlight
let hasSel=false;
function applySearch(q){
  q=q.trim().toLowerCase();
  if(!q){hasSel=false;selArr.fill(0);$('searchinfo').textContent='';}
  else{
    const keys=['cell_type','class_label','super_class','sub_class','neuropil'], hit={};
    keys.forEach(k=>{const m=modes[k];hit[k]=new Uint8Array(m.names.length);m.names.forEach((n,i)=>{if(n.toLowerCase().includes(q))hit[k][i]=1;});});
    let n=0;
    for(let i=0;i<N;i++){let ok=0;for(const k of keys){if(hit[k][modes[k].codes[i]]){ok=1;break;}}selArr[i]=ok;n+=ok;}
    hasSel=n>0;if(!hasSel)selArr.fill(0);
    $('searchinfo').textContent=n? n.toLocaleString()+' neurons match' : 'no match';
  }
  visualRevision++;
  if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,selBuf);gl.bufferData(gl.ARRAY_BUFFER,selArr,gl.DYNAMIC_DRAW);}
}

// ---------------------------------------------------------------- time / glow
const last=new Float32Array(N).fill(-1e9);let ptr=0,t=0,playing=false,prevTs=null,dirty=true;
const dur=META.duration;
$('time').max=dur;
function seek(x){
  if(x<t||x>=dur){last.fill(-1e9);ptr=0;}   // rewinding: rebuild from the start
  t=Math.max(0,Math.min(dur,x));
  while(ptr<M&&st[ptr]<=t){last[si[ptr]]=st[ptr];ptr++;}
  $('time').value=t;$('tlabel').textContent='t = '+t.toFixed(1)+' ms';dirty=true;
}
function sendGlow(){if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,glowBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,glowArr);}}
function updateGlow(){
  const tau=+$('tau').value;
  for(let i=0;i<N;i++){const l=last[i];glowArr[i]=l>-1e8?Math.exp(-(t-l)/tau):0;}
  sendGlow();dirty=false;
}
function setPlaying(p){playing=p;prevTs=null;$('play').textContent=p?'Pause':'Play';}
$('play').onclick=()=>{ if(!playing&&t>=dur-1e-6)seek(0); setPlaying(!playing); };
$('time').oninput=e=>{seek(+e.target.value);};
$('tau').onchange=()=>{dirty=true;};
window.addEventListener('keydown',e=>{
  if(['INPUT','SELECT','BUTTON','TEXTAREA','SUMMARY'].includes(e.target.tagName))return;
  if(e.code==='Space'){e.preventDefault();$(liveMode?'pauseLive':'play').click();}
  if(e.key==='r'||e.key==='R'){cam=Object.assign({},cam0);anatomy.reset();}
});

// ---------------------------------------------------------------- hover picking (CPU projection)
const tt=$('tt');
function pick(){
  const FX=$('fx').checked?-1:1,FY=$('fy').checked?-1:1,FZ=$('fz').checked?-1:1;
  const m=mvp(),W=cv.clientWidth,H=cv.clientHeight,r=cv.getBoundingClientRect(),mx=mouse.x-r.left,my=mouse.y-r.top;
  let best=-1,bs=1e18;
  for(let i=0;i<N;i++){
    if((hasSel&&selArr[i]<0.5)||(region>=0&&homeCode[i]!==region))continue;
    const x=pos[i*3]*FX,y=pos[i*3+1]*FY,z=pos[i*3+2]*FZ,w=m[3]*x+m[7]*y+m[11]*z+m[15];if(w<=0.05)continue;
    const sx=((m[0]*x+m[4]*y+m[8]*z+m[12])/w*0.5+0.5)*W,sy=(1-((m[1]*x+m[5]*y+m[9]*z+m[13])/w*0.5+0.5))*H;
    const dx=sx-mx,dy=sy-my,d2=dx*dx+dy*dy;if(d2>144)continue;
    const s=d2+w*3;if(s<bs){bs=s;best=i;}
  }
  if(best<0){tt.style.display='none';return;}
  const g=k=>modes[k].names[modes[k].codes[best]];
  tt.innerHTML='<b>'+esc(g('cell_type'))+'</b> &nbsp; '+esc(g('side'))+'<br>'+esc(g('super_class'))+' / '+esc(g('class_label'))+
    '<br>neurotransmitter: '+esc(g('neurotransmitter'))+'<br>home region: '+esc(g('neuropil'))+
    '<br>'+esc(D.root_ids[best])+(liveMode&&liveNet.lastKind[best]?'<br>Last '+(liveNet.lastKind[best]===1?'forced':'threshold')+' spike at '+liveNet.lastSpike[best]+' ms':'')+'<br>Spikes <b>'+(liveMode?liveNet.counts[best]:counts[best])+'</b> &nbsp; <span style="color:#6f7d96">#'+best+'</span>';
  tt.style.display='block';tt.style.left=Math.min(mouse.x+14,innerWidth-250)+'px';tt.style.top=Math.min(mouse.y+14,innerHeight-130)+'px';
  return best;
}

// ---------------------------------------------------------------- render loop
function resize(){const d=Math.min(window.devicePixelRatio||1,2),w=Math.floor(cv.clientWidth*d),h=Math.floor(cv.clientHeight*d);
  if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}}
function frame(ts){
  const liveFrame=updateLiveFrame(ts);
  const needsGlow=dirty||liveFrame;
  if(view==='cells')resize();
  if(!liveMode&&playing){if(prevTs!==null){const dt=(ts-prevTs)/1000;let nt=t+dt*(+$('speed').value);if(nt>=dur){seek(dur);setPlaying(false);}else seek(nt);}prevTs=ts;}
  if(auto&&!drag&&view==='cells')cam.yaw+=0.0025;
  else if(auto&&!anatomy.gesture)anatomy.yaw+=.0025;
  if(dirty){if(!liveMode)updateGlow();else dirty=false;}
  if(!liveMode&&(playing||needsGlow))controlLabels();
  if(view==="cells"&&mouse.dirty&&!drag){mouse.dirty=false;pick();}
  if(!repaint&&!playing&&!auto&&!needsGlow&&!(view==='cells'&&software?.pending)){requestAnimationFrame(frame);return;}
  repaint=false;
  if(view!=='cells'){
    drawAnatomy();requestAnimationFrame(frame);return;
  }
  const dimOn=$('dim').checked&&(liveMode||playing||t>0);
  const base=(+$('bright').value)*(dimOn?0.38:1), size=+$('size').value;
  const flip=[$('fx').checked?-1:1,$('fy').checked?-1:1,$('fz').checked?-1:1];
  const matrix=mvp(), mask=(hasSel||selectionForOverlays)?(focusMask||selArr):null;
  if(gl){
  gl.viewport(0,0,cv.width,cv.height);gl.clearColor(0.02,0.027,0.05,1);gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  drawWiring(matrix,flip);
  gl.useProgram(prog);
  gl.uniformMatrix4fv(U.u_mvp,false,matrix);
  gl.uniform1f(U.u_size,0.010*size);
  gl.uniform1f(U.u_scale,cv.height/(2*Math.tan(FOV/2)));
  gl.uniform1f(U.u_base,base);gl.uniform1f(U.u_hasSel,mask?1:0);
  gl.uniform3fv(U.u_flip,flip);
  [[A.pos,posBuf,3],[A.col,colBuf,3],[A.glow,glowBuf,1],[A.sel,selBuf,1]].forEach(([loc,b,n])=>{
    gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,n,gl.FLOAT,false,0,0);});
  // Draw the anatomical context first so quiet cells cannot cover a fresh spike.
  gl.uniform1f(U.u_flashes,0);gl.drawArrays(gl.POINTS,0,N);
  gl.uniform1f(U.u_flashes,1);gl.drawArrays(gl.POINTS,0,N);
  }else if(cv.width&&cv.height){
    software.draw({matrix,flip,revision:visualRevision,pos,colour:colArr,glow:glowArr,mask,base,size,
      edges:drawIndices,indexCount,pin,incomingEnd,alpha:wireAlpha(),live:liveMode});
  }
  drawRegionBorders(matrix,flip);
  requestAnimationFrame(frame);
}

function makeRegionModels(base, codes, names, extra) {
  const bins=names.map(()=>[]), models=[];
  for(let i=0;i<codes.length;i++) bins[codes[i]].push(i);
  const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<base.length;i++) {
    const k=i%3; low[k]=Math.min(low[k],base[i]); high[k]=Math.max(high[k],base[i]);
  }
  const span=Math.max(.001,...high.map((v,k)=>v-low[k]));
  const middle=low.map((v,k)=>(v+high[k])*.5), pad=span*.008;
  const directions=[];
  for(let j=0;j<64;j++) {
    const z=1-2*(j+.5)/64, radius=Math.sqrt(1-z*z), angle=j*Math.PI*(3-Math.sqrt(5));
    directions.push([radius*Math.cos(angle),radius*Math.sin(angle),z]);
  }
  const skip=new Set(['','(none)','unknown','unspecified','unassigned','unasgd','na']);
  for(let id=0;id<names.length;id++) {
    if(skip.has(names[id].trim().toLowerCase())) continue;
    const members=bins[id];
    const points=members.length ? members.map(i=>[base[3*i],base[3*i+1],base[3*i+2]]) : (extra[id]||[]);
    if(!points.length) continue;
    const axes=[0,1,2].map(k=>Float64Array.from(points,p=>p[k]).sort());
    const centre=axes.map(a=>a[Math.floor(a.length/2)]);
    const scale=axes.map(a=>Math.max(pad,a[Math.floor(a.length*.75)]-a[Math.floor(a.length*.25)]));
    const distances=Float64Array.from(points,p=>Math.hypot(...p.map((x,k)=>(x-centre[k])/scale[k])));
    const cutoff=points.length<16?Infinity:distances.slice().sort()[Math.floor(.94*(points.length-1))];
    const scores=new Float64Array(directions.length).fill(-Infinity), best=new Int32Array(directions.length);
    for(let j=0;j<points.length;j++) {
      if(distances[j]>cutoff) continue;
      const p=points[j];
      for(let k=0;k<directions.length;k++) {
        const d=directions[k], score=p[0]*d[0]+p[1]*d[1]+p[2]*d[2];
        if(score>scores[k]) {scores[k]=score;best[k]=j;}
      }
    }
    const support=directions.map((d,k)=>d.map((v,j)=>points[best[k]][j]+v*pad));
    const radii=support.map(p=>Math.hypot(...p.map((v,k)=>v-centre[k]))).sort((a,b)=>a-b);
    const target=centre.map((v,k)=>middle[k]+2.25*(v-middle[k]));
    models.push({id,name:names[id],count:members.length,centre,target,support,radius:radii[Math.floor(radii.length*.9)]});
  }
  // Start radially, then spread overlapping groups without changing their internal coordinates.
  for(let iteration=0;iteration<80;iteration++) {
    let worst=0;
    for(let i=0;i<models.length;i++) for(let j=i+1;j<models.length;j++) {
      const a=models[i],b=models[j],delta=b.target.map((v,k)=>v-a.target[k]);
      const length=Math.hypot(...delta), gap=a.radius+b.radius+span*.035-length;
      if(gap<=0) continue;
      worst=Math.max(worst,gap);
      if(length<1e-10) {delta.fill(0);delta[(i+j)%3]=1;}
      const step=.38*gap/Math.hypot(...delta);
      for(let k=0;k<3;k++){a.target[k]-=delta[k]*step;b.target[k]+=delta[k]*step;}
    }
    if(worst<span*1e-4)break;
  }
  const shifts=new Float32Array(names.length*3);
  for(const model of models) {
    model.shift=model.target.map((v,k)=>v-model.centre[k]);shifts.set(model.shift,model.id*3);
  }
  return {models,shifts,span};
}
function silhouette(points) {
  if(points.length<3)return points;
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function half(list) {
    const out=[];
    for(const p of list){while(out.length>1&&cross(out[out.length-2],out[out.length-1],p)<=0)out.pop();out.push(p);}
    out.pop();return out;
  }
  return half(points).concat(half(points.slice().reverse()));
}

const restPos=pos.slice(), homeCode=modes.neuropil.codes;
const parts=makeRegionModels(restPos,homeCode,modes.neuropil.names,D.region_samples||{});
const layer=$('outlineLayer'), pen=layer.getContext('2d');
const regionPalette=palette(modes.neuropil);
const partColours=regionPalette.map(c=>'rgb('+c.map(x=>Math.round(255*x)).join(',')+')');
const allPairs=dec(D.pairs,Uint32Array), totalPairs=allPairs.length/2;
D.pairs=null;
const shortIndices=N<=65536, canIndex=!!gl&&(shortIndices||!!gl.getExtension('OES_element_index_uint'));
const IndexType=shortIndices?Uint16Array:Uint32Array;
const gpuType=gl&&(shortIndices?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT);
const indices=shortIndices?new Uint16Array(allPairs):allPairs;
const fullIndexBuffer=canIndex?gl.createBuffer():null, filteredBuffer=canIndex?gl.createBuffer():null;
if(canIndex) {
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,fullIndexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
}
const lineProgram=gl&&gl.createProgram(), lineU={};
if(gl){
gl.attachShader(lineProgram,sh(gl.VERTEX_SHADER,
  'attribute vec3 xyz; attribute vec3 rgb; uniform mat4 m; uniform vec3 flip; uniform vec3 tint; uniform float tintAmount; varying vec3 col; void main(){gl_Position=m*vec4(xyz*flip,1.);col=mix(rgb,tint,tintAmount);}'));
gl.attachShader(lineProgram,sh(gl.FRAGMENT_SHADER,
  'precision mediump float; varying vec3 col; uniform float opacity; void main(){gl_FragColor=vec4(col,opacity);}'));
gl.bindAttribLocation(lineProgram,0,'xyz');gl.bindAttribLocation(lineProgram,1,'rgb');gl.linkProgram(lineProgram);
if(!gl.getProgramParameter(lineProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(lineProgram));
for(const key of ['m','flip','tint','tintAmount','opacity'])lineU[key]=gl.getUniformLocation(lineProgram,key);
}
const temporary=gl&&!canIndex?new Float32Array(8192*2*6):null;
const temporaryBuf=temporary?mkbuf(temporary,gl.STREAM_DRAW):null;
let drawIndices=indices, activeIndexBuffer=fullIndexBuffer, indexCount=0, incomingEnd=0;
let pin=-1, region=-1, spread=0, repaint=true, focusMask=null, selectionForOverlays=false;
let explorerReady=false;
let visibleLoops=[];
function setWireSelection() {
  let count=$('wireMode').value==='all'?totalPairs:D.backbone;
  if(pin>=0)count=totalPairs;
  if($('wireMode').value==='off')count=0;
  const filtered=pin>=0||region>=0||hasSel;
  visibleLoops=[];incomingEnd=0;
  if(pin>=0) {
    const incoming=[],outgoing=[];focusMask=new Float32Array(N);focusMask[pin]=1;
    for(let j=0;j<count*2;j+=2) {
      const a=indices[j],b=indices[j+1];
      if(a!==pin&&b!==pin)continue;
      (a===pin?outgoing:incoming).push(a,b);focusMask[a]=focusMask[b]=1;
      if(a===b)visibleLoops.push(a);
    }
    incomingEnd=incoming.length;
    drawIndices=new IndexType(incoming.length+outgoing.length);
    drawIndices.set(incoming);drawIndices.set(outgoing,incoming.length);
    indexCount=drawIndices.length;
    $('pinText').textContent=D.root_ids[pin]+' · '+incoming.length/2+' in / '+outgoing.length/2+' out';
    $('pinStatus').hidden=false;
  } else {
    $('pinStatus').hidden=true;
    focusMask=region>=0?new Float32Array(N):null;
    if(focusMask) for(let i=0;i<N;i++)focusMask[i]=homeCode[i]===region&&(!hasSel||selArr[i]>.5)?1:0;
    if(filtered) {
      const result=new IndexType(count*2);let k=0;
      const mask=focusMask||selArr;
      for(let j=0;j<count*2;j+=2){
        const a=indices[j],b=indices[j+1];
        if(mask[a]<.5&&mask[b]<.5)continue;
        result[k++]=a;result[k++]=b;if(a===b)visibleLoops.push(a);
      }
      drawIndices=result.subarray(0,k);indexCount=k;
    } else {
      drawIndices=indices;indexCount=count*2;
      for(let j=0;j<indexCount;j+=2)if(indices[j]===indices[j+1])visibleLoops.push(indices[j]);
    }
  }
  selectionForOverlays=focusMask!==null;
  visualRevision++;
  if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,selBuf);gl.bufferData(gl.ARRAY_BUFFER,focusMask||selArr,gl.DYNAMIC_DRAW);}
  if(canIndex) {
    activeIndexBuffer=filtered?filteredBuffer:fullIndexBuffer;
    if(filtered){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,filteredBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,drawIndices,gl.DYNAMIC_DRAW);}
  }
  $('wireStats').textContent=(indexCount/2).toLocaleString()+' of '+totalPairs.toLocaleString()+' directed connections';
  repaint=true;
}
function attributeAt(i,b,n,stride=0,delta=0) {
  gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,gl.FLOAT,false,stride,delta);
}
function drawRange(start,end,tint,amount,alpha) {
  if(end<=start)return;
  gl.uniform3fv(lineU.tint,tint);gl.uniform1f(lineU.tintAmount,amount);gl.uniform1f(lineU.opacity,alpha);
  if(canIndex) {
    gl.drawElements(gl.LINES,end-start,gpuType,start*IndexType.BYTES_PER_ELEMENT);
  } else {
    // WebGL 1 without 32-bit indices. Gather a bounded chunk from the same live positions.
    const chunkSize=temporary.length/6;
    for(let j=start;j<end;j+=chunkSize) {
      const n=Math.min(end-j,chunkSize);
      for(let k=0;k<n;k++){
        const src=3*drawIndices[j+k],dst=6*k;
        for(let d=0;d<3;d++){temporary[dst+d]=pos[src+d];temporary[dst+3+d]=colArr[src+d];}
      }
      gl.bindBuffer(gl.ARRAY_BUFFER,temporaryBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,temporary.subarray(0,n*6));
      gl.drawArrays(gl.LINES,0,n);
    }
  }
}
function wireAlpha(){
  return Math.max(.045,Math.min(.64,.33*Math.sqrt(240000/Math.max(1,indexCount/2))))*(liveMode?.30:1);
}
function drawWiring(matrix,flip) {
  if(!indexCount)return;
  gl.useProgram(lineProgram);
  // The point pass enables four attributes. A fallback chunk owns just two.
  for(const loc of Object.values(A))if(loc>1)gl.disableVertexAttribArray(loc);
  gl.uniformMatrix4fv(lineU.m,false,matrix);
  gl.uniform3fv(lineU.flip,flip);
  gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  if(canIndex){
    attributeAt(0,posBuf,3);attributeAt(1,colBuf,3);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,activeIndexBuffer);
  } else {attributeAt(0,temporaryBuf,3,24,0);attributeAt(1,temporaryBuf,3,24,12);}
  if(pin>=0) {
    drawRange(0,incomingEnd,[.34,.94,.95],1,.87);
    drawRange(incomingEnd,indexCount,[1,.73,.39],1,.88);
  } else {
    drawRange(0,indexCount,[.60,.85,.88],.32,wireAlpha());
  }
  gl.disableVertexAttribArray(0);gl.disableVertexAttribArray(1);
}
function applyDissection() {
  const previous=spread;
  spread=+$('spread').value/100;
  $('spreadValue').value=Math.round(spread*100)+'%';
  for(let i=0;i<N;i++) {
    const a=i*3,b=homeCode[i]*3;
    for(let k=0;k<3;k++)pos[a+k]=restPos[a+k]+spread*parts.shifts[b+k];
  }
  // Keep zoom continuous while the model's overall diameter grows.
  cam.dist*=(1+spread*1.55)/(1+previous*1.55);
  visualRevision++;
  if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,posBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,pos);}
  tt.style.display='none';repaint=true;
}
let lastOutline='';
function drawRegionBorders(m,flip) {
  if(layer.width!==cv.width||layer.height!==cv.height){layer.width=cv.width;layer.height=cv.height;}
  const w=layer.width,h=layer.height,dpr=w/Math.max(1,cv.clientWidth);
  const key=[w,h,m.join(','),flip.join(','),visualRevision,$('showBorders').checked,liveMode].join('|');
  if(key===lastOutline)return;lastOutline=key;
  pen.clearRect(0,0,w,h);
  function project(x,y,z) {
    x*=flip[0];y*=flip[1];z*=flip[2];
    const pw=m[3]*x+m[7]*y+m[11]*z+m[15];if(pw<=.05)return null;
    return [(.5+.5*(m[0]*x+m[4]*y+m[8]*z+m[12])/pw)*w,(.5-.5*(m[1]*x+m[5]*y+m[9]*z+m[13])/pw)*h];
  }
  for(const i of visibleLoops) {
    const p=project(pos[i*3],pos[i*3+1],pos[i*3+2]);if(!p)continue;
    pen.strokeStyle='#f3c181';pen.lineWidth=dpr;pen.beginPath();pen.arc(p[0]+3*dpr,p[1]-3*dpr,4*dpr,0,2*Math.PI);pen.stroke();
  }
  if(!$('showBorders').checked)return;
  for(const r of parts.models) {
    const delta=r.shift.map(x=>x*spread),pts=[];
    for(const v of r.support){const p=project(v[0]+delta[0],v[1]+delta[1],v[2]+delta[2]);if(p)pts.push(p);}
    if(pts.length<3)continue;
    const path=silhouette(pts), chosen=region===r.id;
    pen.globalAlpha=chosen?.98:region>=0?.09:pin>=0?.17:liveMode?.32:.57;
    pen.lineWidth=dpr*(chosen?2.2:1.1);pen.strokeStyle=partColours[r.id];
    pen.setLineDash(r.count?[]:[3*dpr,2*dpr]);
    pen.beginPath();pen.moveTo(path[0][0],path[0][1]);
    for(let k=1;k<path.length;k++)pen.lineTo(path[k][0],path[k][1]);
    pen.closePath();pen.stroke();
    if(chosen) {
      const top=path.reduce((a,b)=>a[1]<b[1]?a:b);
      pen.font='600 '+Math.round(12*dpr)+'px system-ui';pen.fillStyle='#f2fafc';
      pen.fillText(r.name,Math.max(3,Math.min(w-68*dpr,top[0]+5*dpr)),Math.max(14*dpr,Math.min(h-3,top[1]-4*dpr)));
    }
  }
  pen.globalAlpha=1;pen.setLineDash([]);
}
function refreshRegionInfo() {
  const model=parts.models.find(r=>r.id===region);
  if(typeof explorerReady!=='undefined'&&explorerReady&&view==='atlas'){
    let desc=$('paint').value==='structure'?'Visual · blue   /   Smell · peach   /   Mushroom body · lilac   /   Mechanosensory · mint   /   Navigation · gold':
      'Surface colour shows the recent mix of forced and threshold spikes. Select a region to inspect it.';
    if(model)desc=FlyRegions.describe(model.name).title+' · '+model.name+' · '+model.count.toLocaleString()+' assigned cells · highlighted in front';
    $('regionStats').textContent=desc;return;
  }
  $('regionStats').textContent=model?(model.count?model.count.toLocaleString()+' home neurons · estimated envelope':'Connection-midpoint estimate · no positioned home neurons'):
    parts.models.length+' estimated outlines · straight lines link connected cell centroids. Select a cell to trace its partners.';
}
for(const r of parts.models){const opt=document.createElement('option');opt.value=r.id;opt.textContent=FlyRegions.describe(r.name).title+' ('+r.name+')';$('inspectRegion').appendChild(opt);}
refreshRegionInfo();
$('spread').addEventListener('input',applyDissection);
$('wireMode').addEventListener('change',setWireSelection);
$('inspectRegion').addEventListener('change',e=>chooseRegion(+e.target.value));
$('clearPin').addEventListener('click',()=>{pin=-1;setWireSelection();});
$('search').addEventListener('input',()=>{pin=-1;queueMicrotask(setWireSelection);});
let pointerStart=null, pointerTravel=0;
cv.addEventListener('pointerdown',e=>{pointerTravel=0;pointerStart=e.button===0&&!e.shiftKey?[e.clientX,e.clientY]:null;});
cv.addEventListener('pointermove',e=>{
  if(pointerStart)pointerTravel=Math.max(pointerTravel,Math.hypot(e.clientX-pointerStart[0],e.clientY-pointerStart[1]));
  if(drag)repaint=true;
});
cv.addEventListener('pointercancel',()=>{pointerStart=null;});
cv.addEventListener('pointerup',e=>{
  if(pointerStart&&pointerTravel<4) {
    mouse.x=e.clientX;mouse.y=e.clientY;
    const hit=pick();pin=hit===pin||hit==null?-1:hit;
    if(liveMode&&pin>=0)watchCell(pin);
    setWireSelection();
  }
  pointerStart=null;
});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){pin=-1;setWireSelection();}
  if((e.key==='r'||e.key==='R')&&e.target.tagName!=='INPUT')cam.dist=cam0.dist*(1+spread*1.55);
  repaint=true;
});
for(const type of ['input','change','click','wheel','pointerup'])document.addEventListener(type,()=>{repaint=true;},true);
window.addEventListener('resize',()=>{repaint=true;});
setWireSelection();

// All three displays consume one fixed-step clock. The saved experiment retains its own timeline.
const inputSets=FlyDynamics.cues.map(c=>D.arena.inputs[c.key]);
const pairCounts=dec(D.pair_counts,D.count_bytes===2?Uint16Array:Uint32Array);
const liveNet=new FlyDynamics.Network(N,allPairs,pairCounts,dec(D.arena.signs,Int8Array),
  inputSets,D.arena.model,D.arena.scale,META.seed??784);
D.pair_counts=null;
const env=new FlyDynamics.Arena(liveNet);
const world=new FlyWorld.Renderer($('world')), rasterCanvas=$('raster'), rasterCtx=rasterCanvas.getContext('2d');
let liveMode=true, liveRunning=true, previousLiveFrame=null, liveRemainder=0, lastDisplayTick=-1;
let lastWorldTimestamp=-Infinity;
const cueButtons=Array.from(document.querySelectorAll('[data-cue]'));

// A 96-tick ring keeps pre-reset voltage and the event type for every cell.
// The graph, regional summaries, raster and arena share exactly one model clock.
const areaNames=modes.neuropil.names, log=new FlyRegions.Log(liveNet,homeCode,areaNames);
const areaInfo=areaNames.map(FlyRegions.describe);
const anatomy=new FlyAnatomy.View($('anatomy'),areaNames,dec,chooseRegion,hoverArea,()=>{repaint=true;});
const byId=Object.fromEntries(anatomy.meshes.map(r=>[r.id,r]));
const heat=new Float32Array(areaNames.length), ratio=new Float32Array(areaNames.length);
const regionalRows=[], firing=[];
const fmt=n=>n.toLocaleString('en-US');
const setText=(id,s)=>{if($(id).textContent!==String(s))$(id).textContent=String(s);};
const field=(key,i)=>modes[key].names[modes[key].codes[i]];
const trialLabels=['Light flash','Fruit odour','Air puff','Quiet'];
const colour1='#ffc16d',colour2='#6debd9';
let view='atlas',lastView='atlas',comparison=false,holdRows=false,stopAt=-1;
let watched=-1,inspectedTick=-1,trialNumber=-1;
let centres=null,localStatus=null,loadedPre=-1,loadedPost=-1,requestNo=0,renderedSite=-2;
const local=location.protocol==='http:'&&location.hostname==='127.0.0.1';
let statusTimer=null,gettingCentres=false;
function advance(){
  env.step();
  if(env.active>=0&&env.started===liveNet.tick-1)log.mark(env.started,env.active);
  log.take();
  if(liveNet.tick===stopAt){
    stopAt=-1;liveRunning=false;liveRemainder=0;world.dirty=true;
    setText('trialStatus',trialLabels[trialNumber]+' · 80 ms complete · '+fmt(liveNet.totalDriven)+' driven + '+fmt(liveNet.totalNetwork)+' network spikes.');
  }
}
function showGlow(){
  liveNet.glow(glowArr,+$('tau').value);
  const filter=+$('kind').value;
  firing.length=0;
  for(let i=0;i<N;i++){
    if(filter&&liveNet.lastKind[i]!==filter)glowArr[i]=0;
    if(centres&&Math.abs(glowArr[i])>=.18)firing.push(i);
  }
  sendGlow();
}
function runTrial(){
  trialNumber=+$('trial').value;
  env.reset(false);log.reset();inspectedTick=-1;
  if(trialNumber<3)env.trigger(trialNumber);
  log.mark(0,trialNumber===3?-1:trialNumber);
  stopAt=80;liveRunning=true;previousLiveFrame=null;liveRemainder=0;
  $('window').value='80';setText('trialStatus',trialLabels[trialNumber]+' · running from rest…');
  showGlow();liveStatus();world.dirty=true;repaint=true;
}
function chooseRegion(id){
  region=byId[id]?id:-1;pin=-1;
  $('inspectRegion').value=String(region);
  if(region<0)$('isolate').checked=false;
  $('isolate').disabled=region<0;
  const r=areaInfo[region];
  if(r?.side&&$('side').value&&r.side!==$('side').value)$('side').value='';
  if($('isolate').checked)anatomy.reset();
  if(view==='circuit')setView('atlas');
  refreshRegionInfo();setWireSelection();
  if(region>=0){
    const source=log.example(region,+$('kind').value);
    watchCell(source>=0?source:(log.members[region][0]??-1));
  }else watchCell(-1);
  refreshActivity();repaint=true;
}
function hoverArea(id,e){
  if(id<0||!e){tt.style.display='none';return;}
  const info=areaInfo[id],a=log.recent[2*id],b=log.recent[2*id+1];
  tt.innerHTML='<b>'+esc(info.title)+'</b> · '+esc(info.name)+'<br>'+fmt(log.members[id].length)+' assigned cells<br>'+
    fmt(a)+' driven · '+fmt(b)+' network / '+$('window').value+' ms<br>Click to inspect this region';
  tt.style.left=Math.max(4,Math.min(e.clientX+13,innerWidth-273))+'px';
  tt.style.top=Math.max(4,Math.min(e.clientY+14,innerHeight-112))+'px';tt.style.display='block';
}
function setView(mode){
  const changed=view!==mode;view=mode;
  const atlas=mode==='atlas',graph=mode==='cells',circuit=mode==='circuit';
  for(const k of ['atlas','cells','circuit'])$(k+'Tab').setAttribute('aria-pressed',String(mode===k));
  cv.hidden=layer.hidden=!graph;$('anatomy').hidden=graph;
  $('atlasSettings').hidden=!atlas;$('graphSettings').hidden=!graph;
  $('atlasTools').hidden=$('regionPicker').hidden=$('regionStats').hidden=circuit;
  $('isolateLabel').hidden=$('labelsLabel').hidden=!atlas;
  $('circuitTools').hidden=$('circuitLegend').hidden=!circuit;
  $('spikeKey').hidden=circuit||(atlas&&$('paint').value==='structure');
  tt.style.display='none';mouse.dirty=false;settings(false);
  if(!graph&&anatomy.mode!==mode){
    anatomy.mode=mode;anatomy.which=-1;anatomy.reset();
  }
  if(circuit&&changed){
    if(watched<0){
      const i=latestExample();
      watchCell(i>=0?i:inputSets[1].left[0]);
    }
    if(watched>=0)showPartners();
  }
  pairLayout();refreshRegionInfo();lastOutline='';repaint=true;
}
function drawAnatomy(){
  let pulse=0;
  if(view==='circuit'&&loadedPre>=0){
    const eventAt=liveNet.tick-1-liveNet.delay,filter=+$('kind').value;
    // Multiple driven events may occur less than one delay apart. Use the ring,
    // so a newer presynaptic event cannot hide an earlier arrival.
    for(let age=0;age<80&&eventAt-age>=0;age++){
      const kind=log.sample(loadedPre,eventAt-age)?.kind;
      if(kind&&(!filter||filter===kind)){pulse=Math.exp(-age/(+$('tau').value));break;}
    }
    const event=i=>liveNet.lastKind[i]?(liveNet.lastKind[i]===1?'forced':'threshold')+' at '+fmt(liveNet.lastSpike[i])+' ms':'none';
    setText('pairEvent','Last pre spike · '+event(loadedPre)+(loadedPost<0?'':'    /    Last post spike · '+event(loadedPost)+'    /    Model delay · '+liveNet.delay+' ms'));
  }
  if(view==='circuit' && !anatomy.lines.length && !anatomy.sites.length && loadedPre>=0){
    const rows=[loadedPre,loadedPost].filter(i=>i>=0).map(id=>({
      id, name:field('cell_type',id)+' · '+areaNames[homeCode[id]]
    }));
    plotPair($('pairPlot'),rows,log,liveNet,selectedWeight,selectedCount);
    return;
  }
  anatomy.draw({region,side:$('side').value,solo:region>=0&&$('isolate').checked,
    spread,borders:$('showBorders').checked,labels:$('labels').checked,opacity:+$('opacity').value,
    paint:$('paint').value,heat,ratio,centres,home:homeCode,glow:glowArr,byId,firing,
    dots:$('dots').checked,pulse});
  if(view==='circuit'&&renderedSite!==anatomy.which){
    renderedSite=anatomy.which;
    const s=anatomy.sites[renderedSite];
    if(s)setText('siteInfo',(renderedSite+1)+' / '+fmt(anatomy.sites.length)+' · '+s[10]+' · '+fmt(s[9])+' voxels · centre ('+s.slice(3,6).map(v=>v.toFixed(3)).join(', ')+') µm');
    else setText('siteInfo',fmt(anatomy.sites.length)+' predicted contacts · click a marker to zoom');
  }
}
function fitScene(){
  if(view==='cells')cam={...cam0,dist:cam0.dist*(1+spread*1.55)};
  else{anatomy.which=-1;anatomy.reset();}
  repaint=true;
}
function makeRows(){
  for(const mesh of anatomy.meshes){
    const id=mesh.id,info=mesh.info,el=document.createElement('button');
    el.className='chartRow';el.title=info.title+' ('+info.name+')';
    const cols=Array.from({length:5},()=>{const cell=document.createElement('span');el.appendChild(cell);return cell;});
    cols[0].innerHTML=esc(info.label)+'<small>'+esc(info.name)+' · '+fmt(log.members[id].length)+' cells</small>';
    const bars=[document.createElement('i'),document.createElement('i')];
    bars[0].style.background=colour1;bars[1].style.background=colour2;
    el.addEventListener('click',()=>chooseRegion(id));
    $('rows').appendChild(el);
    regionalRows.push({id,el,cols,bars,info,cells:log.members[id].length,match:(info.title+' '+info.name).toLowerCase()});
  }
}
function header(){
  $('now').setAttribute('aria-pressed',String(!comparison));$('compare').setAttribute('aria-pressed',String(comparison));
  $('bench').hidden=!comparison;
  $('chartHead').className='chartHead'+(comparison?' compare':'');
  const head=comparison?['Region','Light','Odour','Air','Quiet']:['Region','Activity','Driven','Network','First'];
  $('chartHead').innerHTML=head.map(t=>'<span>'+t+'</span>').join('');
  for(const {el,cols,bars} of regionalRows){
    el.className='chartRow'+(comparison?' compare':'');
    cols[1].className=comparison?'':'bar';
    for(let k=1;k<=4;k++){cols[k].textContent='';cols[k].style.background='';}
    if(!comparison)for(const bar of bars)cols[1].appendChild(bar);
  }
  $('rows').scrollTop=0;
  refreshActivity();
}
function earliest(a,b,filter){
  if(filter===1)return a;
  if(filter===2)return b;
  if(a<0)return b;
  if(b<0)return a;
  return Math.min(a,b);
}
function updateRows(){
  const query=$('findRegion').value.trim().toLowerCase(), order=$('sortBy').value;
  const kind=+$('kind').value, per=$('metric').value==='per';
  const counts=log.sum(+$('window').value);
  const metric=(n,pop)=>per?100*n/Math.max(1,pop):n;
  const display=(v)=>per?(v===0?'0':v<.1?'<0.1':v.toFixed(1)):fmt(v);
  let peak=0,best=0,shown=0;
  for(const row of regionalRows){
    const {id,cells}=row;
    row.el.hidden=!row.match.includes(query);
    if(!row.el.hidden)shown++;
    row.a=kind===2?0:counts[id*2];row.b=kind===1?0:counts[id*2+1];
    row.live=metric(row.a+row.b,cells);
    row.first=earliest(log.first[2*id],log.first[2*id+1],kind);
    row.level=row.live;ratio[id]=row.a/(row.a+row.b||1);
    peak=Math.max(peak,row.live);
    if(comparison){
      let min=Infinity;
      row.values=window.flyTrials.map(trial=>{
        const [a,b,ta,tb]=trial[id],first=earliest(ta??-1,tb??-1,kind);
        if(first>=0)min=Math.min(min,first);
        return metric((kind===2?0:a)+(kind===1?0:b),cells);
      });
      row.level=Math.max(...row.values);row.first=isFinite(min)?min:-1;
    }
    best=Math.max(best,row.level);
  }
  const sorted=regionalRows.slice().sort((a,b)=>{
    if(order==='first'&&a.first!==b.first)return (a.first<0?Infinity:a.first)-(b.first<0?Infinity:b.first);
    if(order!=='name'&&a.level!==b.level)return b.level-a.level;
    return a.info.title.localeCompare(b.info.title);
  });
  let rank=0;
  for(const row of sorted){
    const {el,id,cols,cells,bars}=row;
    if(!holdRows)el.style.order=String(rank++);
    el.setAttribute('aria-pressed',String(region===id));
    heat[id]=peak?Math.log1p(row.live)/Math.log1p(peak):0;
    if(el.hidden)continue;
    if(comparison){
      row.values.forEach((n,k)=>{
        const c=cols[k+1];
        c.textContent=cells?display(n):'—';
        c.style.background=n?'rgba(73,209,190,'+(.08+.35*Math.log1p(n)/Math.log1p(best||1))+')':'';
        const r=window.flyTrials[k][id];
        c.title=trialLabels[k]+' · '+r[0]+' driven, '+r[1]+' network · first driven '+(r[2]===null?'—':r[2]+' ms')+' · first network '+(r[3]===null?'—':r[3]+' ms');
      });
    }else{
      const factor=100/Math.max(.0001,peak);
      bars[0].style.width=(factor*metric(row.a,cells))+'%';bars[1].style.width=(factor*metric(row.b,cells))+'%';
      cols[2].textContent=cells&&kind!==2?display(metric(row.a,cells)):'—';
      cols[3].textContent=cells&&kind!==1?display(metric(row.b,cells)):'—';
      cols[4].textContent=row.first<0?'—':row.first+'';
    }
  }
  const since=log.since<0?'First shows latency in model ms once a stimulus starts.':'First = ms since '+(log.event<0?'Quiet':trialLabels[log.event])+' began at '+fmt(log.since)+' ms.';
  $('noRows').hidden=shown!==0;$('rows').hidden=shown===0;
  setText('chartNote',comparison?'Four separate runs, same seed and start, first 80 ms each. Hover a value for the breakdown. The atlas stays live.':
    since+' A dash means no matching event, no assigned cells or a hidden type. Hover over the list to hold its order.');
  setText('regionHint',(per?'Spikes per 100 assigned cells. Small regions can appear unusually strong.':'Spikes grouped by each cell’s dominant region.')+' The atlas scales brightness to the busiest region. Raster and totals always include both types.');
}
function latestExample(){
  const k=+$('kind').value;
  if(region>=0)return log.example(region,k);
  let best=-1;
  for(const r of regionalRows){
    const i=log.example(r.id,k);
    if(i>=0&&(best<0||liveNet.lastSpike[i]>liveNet.lastSpike[best]))best=i;
  }
  return best;
}
function refreshActivity(){
  if(!explorerReady||!liveMode)return;
  updateRows();
  const info=areaInfo[region];
  $('regionExample').hidden=!info||!log.members[region]?.length;
  if(info&&log.members[region].length){
    const trials=window.flyTrials.map((table,k)=>({k,r:table[region]})).sort((a,b)=>(b.r[0]+b.r[1])-(a.r[0]+a.r[1]));
    const {k,r}=trials[0], total=r[0]+r[1];
    const onset=r[3]===null?'No threshold crossing.':'First threshold crossing at '+r[3]+' ms.';
    setText('regionExample',total?'Largest raw response in the 80 ms trials · '+trialLabels[k]+' with '+fmt(r[0])+' forced and '+fmt(r[1])+' threshold events. '+onset:'No spike in any of the four 80 ms reference trials.');
  }
  $('clearRegion').disabled=$('focusRegion').disabled=!info;
  $('example').disabled=latestExample()<0;
  if(info){
    const n=log.members[region].length;
    setText('regionCode',info.name+'   /   '+fmt(n)+' ASSIGNED CELLS');
    setText('regionName',info.title);setText('regionRole',info.role);
    const i=2*region, a=log.recent[i], b=log.recent[i+1];
    const latency=k=>log.first[k]<0?'—':log.first[k]+' ms';
    setText('regionNumbers',n?fmt(a)+' driven · '+fmt(b)+' network in '+$('window').value+' ms. First after onset — driven '+latency(i)+', network '+latency(i+1)+'.':'There are no cells assigned to this region in the model. Its surface is still available.');
  }else{
    setText('regionCode','REGION GUIDE   /   '+anatomy.meshes.length+' REGIONS');
    setText('regionName','Explore the response');
    setText('regionRole','Select a region on the brain or in the table. Try fruit odour in the antennal lobes, then compare light in the medulla.');
    setText('regionNumbers','Amber events are forced sensory inputs. Teal events occur when the simulated voltage reaches threshold. Timing alone cannot establish which input caused a spike.');
  }
  drawTrace();
}

function watchCell(i){
  watched=Number.isInteger(i)&&i>=0&&i<N?i:-1;
  inspectedTick=-1;
  if(watched>=0){
    const info=areaInfo[homeCode[watched]];
    setText('neuronName',field('cell_type',watched)+' · '+info.name);
    setText('cellFacts',D.root_ids[watched]+' · '+field('class_label',watched)+' · '+field('neurotransmitter',watched)+' · '+fmt(liveNet.row[watched+1]-liveNet.row[watched])+' outgoing partners');
  }else{
    setText('neuronName','Neuron trace');setText('cellFacts','Choose a cell in Cells & wires or inspect the latest spike.');
  }
  $('openGraph').disabled=$('openPair').disabled=watched<0;
  drawTrace();
}
function drawTrace(){
  const c=$('trace'),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight;
  const d=Math.min(window.devicePixelRatio||1,2),i=watched;
  if(w<1||h<1)return;
  if(c.width!==Math.round(w*d)||c.height!==Math.round(h*d)){c.width=Math.round(w*d);c.height=Math.round(h*d);}
  ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);
  const threshold=liveNet.params.v_thresh,n=FlyRegions.traceLength,now=liveNet.tick;
  const samples=[],start=now-n;let lo=liveNet.params.v_reset-3,hi=threshold+3;
  for(let t=Math.max(0,start);i>=0&&t<now;t++){
    const sample=log.sample(i,t);
    lo=Math.min(lo,sample.v-1);hi=Math.max(hi,sample.v+1);
    samples.push({...sample,t});
  }
  const y=v=>8+(hi-v)/(hi-lo)*(h-29);
  const x=t=>37+(w-46)*(t-start)/(n-1);
  ctx.font='10px ui-monospace,monospace';ctx.fillStyle='#9dafc6';
  ctx.fillText(threshold+' mV',2,y(threshold)+3);
  ctx.fillText('−96 ms',37,h-5);ctx.fillText('now',w-28,h-5);
  ctx.strokeStyle='#64768e';ctx.setLineDash([4,4]);
  ctx.beginPath();ctx.moveTo(37,y(threshold));ctx.lineTo(w-5,y(threshold));ctx.stroke();ctx.setLineDash([]);
  if(i<0){
    setText('voltage','');setText('spikeText','Select “Inspect latest spike” to pause on a recent event.');return;
  }
  ctx.strokeStyle='#acbee3';ctx.lineWidth=1.4;ctx.beginPath();
  for(const s of samples)ctx.lineTo(x(s.t),y(s.v));ctx.stroke();
  for(const s of samples)if(s.kind){
    ctx.fillStyle=s.kind===1?colour1:colour2;
    ctx.beginPath();ctx.arc(x(s.t),y(s.v),3,0,Math.PI*2);ctx.fill();
  }
  const probe=log.sample(i,inspectedTick);
  if(probe){
    ctx.strokeStyle='#ffffffaa';ctx.beginPath();ctx.moveTo(x(inspectedTick),4);ctx.lineTo(x(inspectedTick),h-17);ctx.stroke();
  }
  setText('voltage',liveNet.voltage[i].toFixed(1)+' mV · '+fmt(liveNet.counts[i])+' spikes');
  const stamp=probe?inspectedTick:liveNet.lastSpike[i];
  const sample=probe||log.sample(i,stamp),kind=sample?sample.kind:liveNet.lastKind[i];
  const msg=kind===1?'Forced input. The stimulus sampler triggered this event independently of threshold.':
    kind===2?'Network spike. The model reached its '+threshold+' mV threshold and reset to '+liveNet.params.v_reset+' mV.':'No spike at this step.';
  setText('spikeText',stamp<0?'No spike from this neuron yet. Click the trace to inspect a sample.':
    (probe?'Sample at ':'Last spike at ')+fmt(stamp)+' ms'+(sample?' · '+sample.v.toFixed(1)+' mV':' · outside trace')+'. '+msg);
}
function selectSample(e){
  if(watched<0||!liveNet.tick)return;
  const canvas=$('trace'),rect=canvas.getBoundingClientRect();
  const point=(e.clientX-rect.left-37)/Math.max(1,rect.width-46);
  const time=liveNet.tick-FlyRegions.traceLength+Math.round(point*(FlyRegions.traceLength-1));
  if(!log.sample(watched,time))return;
  liveRunning=false;inspectedTick=time;liveStatus();world.dirty=true;repaint=true;
}

// Read SWCs and contact sites only from this launcher's loopback origin.
// Roots stay as decimal strings. Only their nine-digit suffixes become numbers.
let selectedCount=0, selectedWeight=0;
function pairLayout(){
  const circuit=view==='circuit';
  const plot=circuit && loadedPre>=0 && !anatomy.lines.length && !anatomy.sites.length;
  $('pairPlot').hidden=!plot;
  $('anatomy').hidden=view==='cells'||plot;
  $('zoomControls').hidden=plot;
  $('circuitLegend').hidden=!circuit||plot;
  $('markerKey').hidden=plot;
  $('plotKey').hidden=!plot;
  $('pairPlot').style.cursor='default';
}
function resetPair(){
  requestNo++;
  anatomy.lines=[];anatomy.sites=[];anatomy.which=-1;anatomy.key='';
  loadedPre=loadedPost=-1;renderedSite=-2;
  $('siteNav').hidden=true;setText('pairEvent','');pairLayout();repaint=true;
}
function showPartners(){
  if(watched<0)return;
  resetPair();$('root').value=D.root_ids[watched];
  const incoming=$('direction').value==='in', select=$('partners');
  select.textContent='';
  const matches=[];
  for(let j=0;j<totalPairs;j++){
    if(allPairs[2*j+(incoming?1:0)]===watched)
      matches.push([allPairs[2*j+(incoming?0:1)],pairCounts[j]]);
  }
  matches.sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
  for(const [i,count] of matches){
    const opt=document.createElement('option');
    opt.value=String(i);
    opt.textContent=field('cell_type',i)+' · '+D.root_ids[i]+' · '+fmt(count)+' synapses';
    select.appendChild(opt);
  }
  if(matches.length)select.value=String(matches[0][0]);
  select.disabled=!matches.length;
  $('loadPair').textContent=matches.length?'Load pair':'Load cell';
  $('loadPair').disabled=false;
  setText('pairResult',fmt(matches.length)+' '+(incoming?'incoming':'outgoing')+' partners for '+field('cell_type',watched)+'. '+(local?'Partners are ranked by count in the model.':'Use the Python launcher to read your local anatomy files.'));
  loadPair();
}
function findRoot(){
  const s=$('root').value.trim(),i=D.root_ids.indexOf(s);
  if(i<0){
    resetPair();$('loadPair').disabled=true;$('partners').disabled=true;
    setText('pairResult','This ID is outside the positioned graph. Enter an exact 18-digit cell ID from this model.');return;
  }
  watchCell(i);showPartners();
}
async function api(path,options){
  if(!local)throw Error('Start Fly Lab with run.py to read local files.');
  const response=await fetch('/api/'+path,{cache:'no-store',...options});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Local file request failed.');
  return data;
}
async function loadPair(){
  if(watched<0)return;
  if($('root').value.trim()!==D.root_ids[watched]){findRoot();return;}
  resetPair();

  const token=requestNo;
  const other=$('partners').disabled?-1:+$('partners').value;
  const reverse=other>=0&&$('direction').value==='in';
  const pre=reverse?other:watched,post=reverse?watched:other;
  const a=D.root_ids[pre],b=post>=0?D.root_ids[post]:null;
  loadedPre=pre;
  loadedPost=post;
  selectedWeight=0;
  selectedCount=0;
  if(post>=0){
    for(let j=liveNet.row[pre];j<liveNet.row[pre+1];j++){
      if(liveNet.post[j]===post){
        selectedWeight=liveNet.weight[j];
        break;
      }
    }
    for(let j=0;j<totalPairs;j++){
      if(allPairs[2*j]===pre && allPairs[2*j+1]===post){
        selectedCount=pairCounts[j];
        break;
      }
    }
  }
  pairLayout();
  if(!local||(!localStatus?.skeletons && localStatus?.contacts.state!=='ready')){
    setText('pairResult',a+(b?' → '+b:'')+' · Model traces. The local launcher adds reconstructed branches and contact sites.');
    return;
  }
  setText('pairResult','Reading local reconstructions…');
  const jobs=[];
  if(localStatus?.skeletons){
    jobs.push(api('cell/'+a).then(r=>({nodes:r.nodes,colour:'#c2a1ff'})));
    if(b&&b!==a)jobs.push(api('cell/'+b).then(r=>({nodes:r.nodes,colour:'#7fceff'})));
  }
  const sites=!!b&&localStatus?.contacts.state==='ready';
  if(sites)jobs.push(api('contacts/'+a+'/'+b));
  const results=await Promise.allSettled(jobs);
  if(token!==requestNo)return;
  const warnings=[];
  for(const result of results){
    if(result.status==='rejected')warnings.push(result.reason.message);
    else if(result.value.nodes)anatomy.lines.push(result.value);
    else anatomy.sites=result.value.sites;
  }
  loadedPre=pre;loadedPost=post;
  const details=[a+(b?' → '+b:''),fmt(anatomy.lines.length)+' SWC trees'];
  if(sites)details.push(fmt(anatomy.sites.length)+' predicted contacts');
  if(!localStatus?.skeletons)warnings.push(localStatus?.loading?'Reading the skeleton ZIP…':'Skeleton ZIP unavailable. Check Local anatomy files.');
  if(!sites&&b)warnings.push('Build the local index to display predicted contacts.');
  if(sites&&!anatomy.sites.length)warnings.push('No matching contact in this table. The model and raw predictions can differ.');
  $('siteNav').hidden=anatomy.sites.length===0;
  setText('pairResult',details.join(' · ')+'. '+warnings.join(' '));
  pairLayout();
  if(view==='circuit')anatomy.reset();
  repaint=true;
}
async function loadCentres(){
  if(gettingCentres||centres)return;
  gettingCentres=true;
  try{
    const res=await fetch('/api/centres',{cache:'no-store'});
    if(!res.ok)throw Error('Could not read the centroid index.');
    const raw=await res.arrayBuffer();
    if(raw.byteLength%16!==0)throw Error('Invalid centroid data.');
    const bytes=new DataView(raw),map=new Map();
    for(let i=0;i<N;i++)map.set(Number(D.root_ids[i].slice(9)),i);
    const positions=new Float32Array(N*3).fill(NaN);
    let hits=0;
    for(let p=0;p<raw.byteLength;p+=16){
      const idx=map.get(bytes.getUint32(p,true));if(idx===undefined)continue;
      for(let a=0;a<3;a++)positions[idx*3+a]=bytes.getFloat32(p+4+4*a,true);
      hits++;
    }
    centres=positions;$('dots').disabled=hits===0;
    setText('dotsHint',fmt(hits)+' cells mapped. Dots mark mean synaptic positions, which can be outside the assigned region.');
    if(liveMode)showGlow();repaint=true;
  }catch(err){setText('dotsHint',err.message);}
  finally{gettingCentres=false;}
}
async function pollFiles(){
  if(!local){
    setText('localState','Static view · Atlas, live simulation and comparisons work here. Start Fly Lab on your computer to open skeletons and contacts.');
    return;
  }
  clearTimeout(statusTimer);
  $('checkFiles').hidden=false;
  try{
    const status=await api('status'),prev=localStatus;
    localStatus=status;
    const table=status.contacts,ready=table.state==='ready',building=table.state==='building';
    const message={missing:'No Princeton table found.',available:'Princeton table found.',ready:fmt(table.rows)+' indexed synapses.',
      building:'Indexing '+table.progress+'% · '+fmt(table.rows)+' rows processed.',error:table.error};
    setText('localState',(status.loading?'Reading skeleton directory…':status.issue||fmt(status.skeletons)+' SWC files found.')+'   '+message[table.state]);
    $('buildIndex').hidden=!['available','error'].includes(table.state);
    $('buildIndex').disabled=false;$('buildIndex').textContent=table.state==='error'?'Retry index':'Build contact index';
    setText('indexHint',ready?'Select a neuron, then open Circuit to inspect a pair. Files stay on this computer.':
      table.state==='missing'?'Look for fafb_v783_princeton_synapse_table.csv.gz in the folder you chose. Restart the launcher after adding files.':
      building?'Keep the launcher open. You can explore the brain while this finishes.':
      'One-time local index · allow 5 GB of free space and keep the launcher open. The large archives stay on your device.');
    if(ready)loadCentres();
    if(view==='circuit'&&watched>=0&&((status.skeletons&&!prev?.skeletons)||(ready&&prev?.contacts.state!=='ready')))loadPair();
    if(status.loading||building)statusTimer=setTimeout(pollFiles,1800);
  }catch(err){
    setText('localState','Local reader unavailable. Keep the Python launcher open and use its address. '+err.message);
    $('buildIndex').hidden=true;
  }
}
function initExplorer(){
  explorerReady=true;
  for(const name of ['atlas','cells','circuit'])$(name+'Tab').onclick=()=>setView(name);
  $('fitView').onclick=fitScene;
  for(const [id,factor] of [['zoomIn',1.28],['zoomOut',1/1.28]])$(id).onclick=()=>{
    if(view==='cells')cam.dist=Math.min(12,Math.max(.3,cam.dist/factor));else anatomy.scaleBy(factor);
    repaint=true;
  };
  $('isolate').onchange=fitScene;
  $('side').onchange=()=>{
    const r=areaInfo[region];if(r?.side&&$('side').value&&r.side!==$('side').value)chooseRegion(-1);
    fitScene();
  };
  $('paint').onchange=()=>{refreshRegionInfo();$('spikeKey').hidden=$('paint').value==='structure';repaint=true;};
  $('step').onclick=()=>{
    liveRunning=false;previousLiveFrame=null;liveRemainder=0;inspectedTick=-1;
    advance();showGlow();world.dirty=true;liveStatus();repaint=true;
  };
  for(const id of ['sequence','restartLive','quiet'])$(id).addEventListener(id==='sequence'?'change':'click',()=>{
    setText('trialStatus','');inspectedTick=-1;
  });
  for(const b of cueButtons)b.addEventListener('click',()=>setText('trialStatus',''));

  $('replay').onclick=runTrial;
  $('now').onclick=()=>{comparison=false;header();};
  $('compare').onclick=()=>{comparison=true;header();};
  for(const id of ['kind','window','metric','sortBy'])$(id).onchange=()=>{
    holdRows=false;showGlow();refreshActivity();repaint=true;
  };
  $('findRegion').oninput=()=>{holdRows=false;$('rows').scrollTop=0;refreshActivity();};
  $('rows').addEventListener('pointerenter',()=>{holdRows=true;});
  $('rows').addEventListener('pointerleave',()=>{holdRows=false;});
  $('rows').addEventListener('focusin',()=>{holdRows=true;});
  $('rows').addEventListener('focusout',()=>{holdRows=false;});
  $('example').onclick=()=>{
    const i=latestExample();if(i<0)return;
    liveRunning=false;previousLiveFrame=null;world.dirty=true;
    watchCell(i);liveStatus();if(view==='circuit')showPartners();repaint=true;
  };
  $('clearRegion').onclick=()=>chooseRegion(-1);
  $('focusRegion').onclick=()=>{setView('atlas');$('isolate').checked=true;fitScene();$('brainStage').scrollIntoView({block:'center'});};
  $('openGraph').onclick=()=>{
    setView('cells');pin=watched;
    if($('wireMode').value==='off')$('wireMode').value='overview';
    setWireSelection();$('brainStage').scrollIntoView({block:'center'});
  };
  $('openPair').onclick=()=>{
    if(view==='circuit')showPartners();else setView('circuit');
    $('brainStage').scrollIntoView({block:'center'});
  };
  $('trace').onclick=selectSample;
  $('useRoot').onclick=findRoot;
  $('root').addEventListener('input',()=>{ $('loadPair').disabled=true; });
  $('root').addEventListener('keydown',e=>{if(e.key==='Enter')findRoot();});
  $('direction').onchange=showPartners;
  $('partners').onchange=loadPair;
  $('loadPair').onclick=loadPair;
  $('nextSite').onclick=()=>anatomy.focusSite(anatomy.which+1);
  $('prevSite').onclick=()=>anatomy.focusSite(anatomy.which<0?-1:anatomy.which-1);
  $('wholePair').onclick=fitScene;
  $('checkFiles').onclick=pollFiles;
  $('buildIndex').onclick=async()=>{
    $('buildIndex').disabled=true;
    try{await api('build',{method:'POST',headers:{'X-Fly-Lab':'index'}});await pollFiles();}
    catch(err){setText('indexHint',err.message);$('buildIndex').disabled=false;}
  };
  makeRows();header();watchCell(-1);setView('atlas');pollFiles();
  const lesson=['#light','#odour','#air','#quiet'].indexOf(location.hash);
  if(lesson>=0){
    comparison=true;
    header();
    $('trial').value=String(lesson);
    runTrial();
  }
}

function controlLabels(){
  $('pauseLive').textContent=liveRunning?'Pause':'Resume';
  $('sequence').checked=env.auto;
  $('brainStatus').textContent=liveMode?(liveRunning?'Running':'Paused'):(playing?'Playing recording':'Recording paused');
  $('brainStatus').parentElement.classList.toggle('paused',liveMode?!liveRunning:!playing);
  $('worldState').textContent=liveMode?(env.active<0?'Quiet':FlyDynamics.cues[env.active].label):'Live arena paused';
  $('behaviour').textContent=liveMode?env.action:'Saved experiment';
  $('modelTime').textContent=liveNet.tick.toLocaleString()+' ms';
  for(let k=0;k<cueButtons.length;k++){
    cueButtons[k].disabled=!liveMode||!liveNet.size[k];cueButtons[k].setAttribute('aria-pressed',String(liveMode&&env.active===k));
  }
  $('quiet').disabled=!liveMode;$('sequence').disabled=!liveMode||!env.cycle.length;
  $('inputLabel').textContent=env.active<0?'Sensory drive':FlyDynamics.cues[env.active].input;
  const exposure=liveMode?Math.round(env.exposure*100):0;
  $('exposureValue').value=exposure+'%';$('exposureFill').style.width=exposure+'%';
}
function drawRaster(){
  const w=rasterCanvas.clientWidth,h=rasterCanvas.clientHeight,d=Math.min(window.devicePixelRatio||1,2);
  if(w<1||h<1)return;
  if(rasterCanvas.width!==Math.round(w*d)||rasterCanvas.height!==Math.round(h*d)){
    rasterCanvas.width=Math.round(w*d);rasterCanvas.height=Math.round(h*d);
  }
  const c=rasterCtx,size=FlyDynamics.historySize,rows=FlyDynamics.rasterRows;
  c.setTransform(d,0,0,d,0,0);c.fillStyle='#0b171d';c.fillRect(0,0,w,h);
  for(let col=1;col<4;col++){c.fillStyle='#243237';c.fillRect(Math.round(w*col/4),0,1,h);}
  const width=w/size,height=h/rows,now=liveNet.tick;
  for(let age=1;age<=Math.min(now,size);age++){
    const from=((now-age)%size)*rows*2,x=(size-age)*width;
    for(let row=0;row<rows;row++)for(let kind=0;kind<2;kind++){
      const value=liveNet.raster[from+2*row+kind];if(!value)continue;
      c.globalAlpha=Math.min(1,.45+.2*Math.log1p(value));c.fillStyle=kind?'#6debd9':'#ffc16d';
      c.fillRect(x+kind*width*.43,row*height,Math.max(.9,.57*width),Math.max(1,height*.84));
    }
  }
  c.globalAlpha=1;
}
function liveStatus(){
  const [driven,network]=liveNet.windowCounts();
  $('inputCount').textContent=driven.toLocaleString();$('networkCount').textContent=network.toLocaleString();
  controlLabels();drawRaster();refreshActivity();lastDisplayTick=liveNet.tick;
}
function updateLiveFrame(ts){
  let steps=0;
  if(liveMode&&liveRunning&&previousLiveFrame!==null){
    // Drop long background-tab gaps. A slow frame advances brain and fly by identical steps.
    liveRemainder+=Math.min(80,Math.max(0,ts-previousLiveFrame))*.04*(+$('liveSpeed').value);
    steps=Math.floor(liveRemainder);liveRemainder-=steps;
    for(let i=0;i<steps&&liveRunning;i++)advance();
  }
  previousLiveFrame=ts;
  const fresh=liveMode&&(steps>0||lastDisplayTick<0);
  if(fresh){
    showGlow();
    if(liveNet.tick-lastDisplayTick>=3||lastDisplayTick<0||!liveRunning||env.started===liveNet.tick-1)liveStatus();
  }
  if(world.dirty||(fresh&&ts-lastWorldTimestamp>=1000/30)){
    world.draw(env);lastWorldTimestamp=ts;
  }
  return fresh;
}
function switchMode(){
  liveMode=$('runMode').value==='live';setPlaying(false);previousLiveFrame=null;liveRemainder=0;
  for(const id of ['pauseLive','restartLive','liveSpeed','neuralFoot','step','viewbar','analysis','sources'])$(id).hidden=!liveMode;
  $('bar').hidden=liveMode;
  if(!liveMode)lastView=view;
  setView(liveMode?lastView:'cells');
  $('drivenKey').hidden=!liveMode;
  $('networkKey').textContent=liveMode?'Network spike':'Recorded spike';
  if(liveMode){lastDisplayTick=-1;showGlow();liveStatus();}
  else{seek(t);updateGlow();}
  world.dirty=true;repaint=true;controlLabels();
}
$('runMode').addEventListener('change',switchMode);
$('pauseLive').addEventListener('click',()=>{liveRunning=!liveRunning;inspectedTick=-1;previousLiveFrame=null;liveStatus();world.dirty=true;repaint=true;});
$('restartLive').addEventListener('click',()=>{
  stopAt=-1;env.reset(env.auto);log.reset();inspectedTick=-1;previousLiveFrame=null;liveRemainder=0;lastDisplayTick=-1;
  showGlow();world.dirty=true;liveStatus();repaint=true;
});
$('sequence').addEventListener('change',e=>{stopAt=-1;env.setAuto(e.target.checked);controlLabels();});
cueButtons.forEach((button,k)=>button.addEventListener('click',()=>{
  stopAt=-1;env.trigger(k);env.exposure=0;log.mark(liveNet.tick,k);world.dirty=true;liveStatus();repaint=true;
}));
$('quiet').addEventListener('click',()=>{stopAt=-1;env.clear();log.mark(liveNet.tick,-1);world.dirty=true;liveStatus();repaint=true;});
$('cameraView').addEventListener('change',e=>{world.follow=e.target.value==='follow';world.dirty=true;});
$('tau').addEventListener('change',()=>{if(liveMode){showGlow();repaint=true;}});
window.addEventListener('resize',()=>{world.dirty=true;lastDisplayTick=-1;repaint=true;});
document.addEventListener('visibilitychange',()=>{previousLiveFrame=null;prevTs=null;});
function settings(show){
  $('panel').hidden=!show;$('toggleSettings').setAttribute('aria-expanded',String(show));
  if(show)$('closeSettings').focus();
}
$('toggleSettings').onclick=()=>settings($('panel').hidden);
$('closeSettings').onclick=()=>{settings(false);$('toggleSettings').focus();};
document.addEventListener('pointerdown',e=>{if(!$('panel').hidden&&!$('panel').contains(e.target)&&!$('toggleSettings').contains(e.target))settings(false);});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('panel').hidden){settings(false);$('toggleSettings').focus();}});
$('modelNumbers').textContent=N.toLocaleString()+' positioned neurons · '+totalPairs.toLocaleString()+' directed connections. Sensory patches: '+
  FlyDynamics.cues.map((c,k)=>liveNet.size[k]+' '+c.input.toLowerCase()).join(', ')+'.';
controlLabels();

// ---------------------------------------------------------------- UI wiring
const sel=$('mode');
modeList.forEach(m=>{const o=document.createElement('option');o.value=m.key;o.textContent=m.label;sel.appendChild(o);});
sel.onchange=()=>setMode(sel.value);
$('search').oninput=e=>applySearch(e.target.value);
$('auto').onchange=e=>{auto=e.target.checked;};
const datasetName=META.dataset.replace(/^flywire_fafb_?/i,'FlyWire FAFB ').replaceAll('_',' ');
$('subtitle').textContent=datasetName+' · '+N.toLocaleString()+' positioned neurons';
$('meta').innerHTML='<b>Experiment</b><br>drive: '+esc(META.stim)+'<br>direct targets (≥ min synapses): '+META.targets.toLocaleString()+
  '<br>duration '+META.duration+' ms · seed '+META.seed+'<br>total spikes: '+META.spikes.toLocaleString()+(META.truncated?' (animation truncated)':'')+
  '<br>edges: '+META.edges.toLocaleString()+'<br><b>Provenance</b><br>connectome '+META.connectome_sha+' · run '+META.manifest+
  '<br>'+esc(META.pos_note);
if(META.anatomical)$('flips').style.display='flex';
$('warn').textContent=(META.anatomical?'Points mark neuron synapse centroids. ':'Positions use a spectral graph layout. ')+'Lines join recorded partners. Borders estimate the extent of each home neuropil. Click a neuron to trace all of its positioned partners. Cyan marks incoming wires and amber marks outgoing wires.';
setMode('neuropil');sel.value='neuropil';
applySearch('');seek(0);
initExplorer();
if(!env.cycle.length){$('runMode').value='record';switchMode();}
requestAnimationFrame(frame);
})();
