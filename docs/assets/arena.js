// Perspective mesh renderer for the arena. Its second canvas shares the neural model clock.
const FlyWorld = (() => {
  const pi=Math.PI, tau=2*pi, add=(a,b)=>a.map((v,k)=>v+b[k]), sub=(a,b)=>a.map((v,k)=>v-b[k]);
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const times=(a,s)=>a.map(v=>v*s), unit=a=>times(a,1/(Math.hypot(...a)||1));
  const mean=points=>times(points.reduce(add,[0,0,0]),1/points.length);
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const rgb=(c,s=1)=>'rgb('+c.map(v=>Math.round(Math.min(255,v*s))).join(',')+')';
  const light=unit([-.52,.9,.45]);
  function face(items,points,colour,normal,alpha=1,both=false) {
    const n=unit(normal),tint=.69+.43*Math.max(-.20,dot(n,light));
    items.push({points,centre:mean(points),normal:n,fill:rgb(colour,tint),alpha,both});
  }
  function stroke(items,a,b,colour,width=.012,alpha=1) {
    items.push({points:[a,b],centre:mix(a,b,.5),line:colour,width,alpha,both:true});
  }
  function sphere(items,centre,radii,colour,rings=6,sectors=12){
    const rows=[];
    for(let j=0;j<=rings;j++){
      const lat=pi*(j/rings-.5),ca=Math.cos(lat),sa=Math.sin(lat);
      rows.push(Array.from({length:sectors},(_,i)=>{
        const u=i*tau/sectors;return [centre[0]+radii[0]*ca*Math.cos(u),centre[1]+radii[1]*sa,centre[2]+radii[2]*ca*Math.sin(u)];
      }));
    }
    for(let j=0;j<rings;j++)for(let i=0;i<sectors;i++){
      const k=(i+1)%sectors;
      const pts=j===0?[rows[j][i],rows[j+1][i],rows[j+1][k]]:
        j===rings-1?[rows[j][i],rows[j+1][i],rows[j][k]]:[rows[j][i],rows[j+1][i],rows[j+1][k],rows[j][k]];
      const n=mean(pts).map((v,k)=>(v-centre[k])/(radii[k]*radii[k]));
      face(items,pts,colour,n);
    }
  }
  function tube(items,a,b,r1,r2,colour,sectors=10){
    const axis=unit(sub(b,a)),side=unit(cross(axis,Math.abs(axis[1])>.85?[1,0,0]:[0,1,0])),up=cross(axis,side);
    const ring=Array.from({length:sectors},(_,i)=>add(times(side,Math.cos(i*tau/sectors)),times(up,Math.sin(i*tau/sectors))));
    const bottom=ring.map(v=>add(a,times(v,r1))),top=ring.map(v=>add(b,times(v,r2)));
    for(let i=0;i<sectors;i++){const k=(i+1)%sectors;face(items,[bottom[i],top[i],top[k],bottom[k]],colour,add(ring[i],ring[k]));}
    face(items,bottom,colour,times(axis,-1));face(items,top,colour,axis);
  }
  function leaf(items,base,tip,width,colour){
    const mid=mix(base,tip,.48),side=unit(cross(sub(tip,base),[0,1,0])),ridge=add(mid,[0,.07,0]);
    const a=add(mid,times(side,width)),b=add(mid,times(side,-width));
    for(const [v,w] of [[base,a],[a,tip],[tip,b],[b,base]]){
      const n=cross(sub(w,v),sub(ridge,v));face(items,[v,w,ridge],colour,n[1]<0?times(n,-1):n,.98,true);
    }
    stroke(items,base,ridge,'#a8c495',.012,.75);stroke(items,ridge,tip,'#aec098',.009,.75);
  }
  function fruit(items,x,z,scale){
    const p=[x,.28*scale,z];sphere(items,p,[.34*scale,.30*scale,.31*scale],[217,108,69],9,16);
    tube(items,[x,.55*scale,z],[x+.055,.73*scale,z+.016],.035,.017,[101,77,48],7);
    leaf(items,[x+.02,.60*scale,z],[x+.31*scale,.72*scale,z+.16*scale],.11*scale,[107,147,81]);
  }
  function environment(){
    const objects=[];
    fruit(objects,-1.25,-.82,1.05);fruit(objects,-1.65,-.68,.62);
    const stems=[[-1.78,-1.48,.8],[-2.02,-1.02,.66],[1.82,.83,.54]];
    for(const [x,z,h] of stems){
      tube(objects,[x,0,z],[x+.06,h,z-.04],.024,.008,[95,114,70],6);
      leaf(objects,[x+.025,h*.4,z],[x-.28,h*.77,z-.15],.12,[98,143,91]);
      leaf(objects,[x+.035,h*.55,z-.01],[x+.29,h*.9,z+.07],.105,[124,158,100]);
      leaf(objects,[x+.055,h*.79,z-.03],[x+.10,h*1.19,z-.26],.09,[106,145,86]);
    }
    for(const [x,z,r,c] of [[1.87,.58,.19,[140,153,138]],[2.0,.4,.11,[166,168,142]],[-.85,-1.5,.13,[163,158,133]],[-1.9,1.68,.09,[146,155,135]],[.72,1.92,.07,[160,162,138]]])
      sphere(objects,[x,r*.31,z],[r,r*.56,r*.72],c,4,8);
    // A down-facing lamp and a horizontal air nozzle have distinct physical sources.
    const lx=1.62,lz=-1.03;
    tube(objects,[lx,.015,lz],[lx,.105,lz],.25,.20,[93,113,115],16);
    tube(objects,[lx,.09,lz],[lx,1.17,lz],.060,.052,[91,115,124],10);
    tube(objects,[lx,1.15,lz],[lx-.26,1.15,lz+.09],.052,.045,[80,102,109],10);
    const bulb=[lx-.27,1.04,lz+.10];
    tube(objects,[bulb[0],1.17,bulb[2]],[bulb[0],.98,bulb[2]],.10,.235,[180,161,115],18);
    tube(objects,[bulb[0],.975,bulb[2]],[bulb[0],.991,bulb[2]],.201,.201,[246,222,159],18);
    tube(objects,[-2.15,.02,1.10],[-2.15,.31,1.10],.14,.087,[116,130,126],10);
    tube(objects,[-2.37,.34,1.17],[-1.82,.35,.99],.17,.12,[119,148,148],14);
    tube(objects,[-1.86,.35,1.00],[-1.80,.35,.98],.14,.135,[162,183,170],16);
    tube(objects,[-1.801,.35,.98],[-1.794,.35,.978],.102,.10,[39,62,65],16);
    return objects;
  }
  function flyMesh(gait,wind) {
    const m=[],dark=[58,47,40],brown=[119,87,57],head=[72,58,45];
    // Profile rings form the striped, tapered abdomen, pointing aft along local x.
    const profile=[[-.65,.028],[-.57,.108],[-.49,.138],[-.46,.146],[-.36,.165],[-.33,.166],[-.23,.16],[-.20,.153],[-.11,.12],[-.07,.082]];
    for(let j=0;j<profile.length-1;j++){
      const [x,r]=profile[j],[xx,rr]=profile[j+1];
      tube(m,[x,.275,0],[xx,.28,0],r,rr,j===1||j===3||j===5||j===7?[194,144,75]:dark,14);
    }
    sphere(m,[.0,.30,0],[.245,.205,.187],brown,7,14);
    for(const s of [-1,1])stroke(m,[-.13,.466,s*.077],[.14,.458,s*.066],'#473b32',.021);
    sphere(m,[.265,.33,0],[.164,.162,.185],head,7,14);
    for(const s of [-1,1]){
      sphere(m,[.302,.347,.132*s],[.130,.132,.083],[171,60,38],7,12);
      sphere(m,[.36,.390,.177*s],[.032,.027,.014],[234,153,99],4,7);
      const ant=[.409,.369,.074*s],arista=[.509,.48,.109*s];
      stroke(m,ant,arista,'#493e31',.022);stroke(m,arista,[.54,.55,.13*s],'#574934',.010);
      for(let i=0;i<3;i++){
        const phase=gait+(i%2?pi:0)+(s>0?0:pi),step=Math.sin(phase)*.065,lift=Math.max(0,Math.cos(phase))*.046;
        const hip=[.135-i*.114,.233,.094*s],knee=[.22-i*.205+step*.35,.14+.022*Math.cos(phase),(.21+.032*i)*s];
        const foot=[.31-i*.325+step,.019+lift,(.315+.024*i)*s];
        stroke(m,hip,knee,'#493a30',.031);stroke(m,knee,foot,'#46392f',.021);
        stroke(m,foot,[foot[0]+.065-i*.026,foot[1]-.001,foot[2]+.033*s],'#473b31',.012);
      }
      const flap=wind*(.15+.12*Math.sin(gait*4));
      const root=[.07,.432,.085*s],tip=[-.62,.372+flap,(.37+.10*wind)*s];
      const outer=[-.33,.385+flap*.8,(.425+.085*wind)*s],inner=[-.41,.386+flap*.6,.169*s];
      const outline=[root,[-.08,.432+flap*.3,.265*s],outer,tip,inner];
      face(m,outline,[162,202,205],[0,1,0],.60,true);
      for(let j=0;j<outline.length;j++)stroke(m,outline[j],outline[(j+1)%outline.length],'#9cb9b8',.012,.93);
      stroke(m,root,tip,'#718f91',.010,.92);stroke(m,[-.17,.413+flap*.45,.25*s],outer,'#829c99',.007,.85);
    }
    return m;
  }
  function placedFly(f,wind) {
    const cs=Math.cos(f.yaw),sn=Math.sin(f.yaw),lift=f.height+.007*Math.sin(f.gait*2);
    const rotate=p=>[cs*p[0]-sn*p[2],p[1],sn*p[0]+cs*p[2]];
    const place=p=>add(rotate(p),[f.x,lift,f.z]);
    return flyMesh(f.gait,wind).map(p=>({...p,points:p.points.map(place),centre:place(p.centre),normal:p.normal&&rotate(p.normal)}));
  }

  class Renderer {
    constructor(canvas){
      this.canvas=canvas;this.ctx=canvas.getContext('2d');this.objects=environment();this.follow=false;
      this.yaw=.27;this.pitch=.60;this.zoom=1;this.drag=null;this.dirty=true;
      canvas.addEventListener('pointerdown',e=>{this.drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);});
      canvas.addEventListener('pointermove',e=>{
        if(!this.drag)return;this.yaw-=(e.clientX-this.drag[0])*.008;
        this.pitch=Math.max(.22,Math.min(1.26,this.pitch+(e.clientY-this.drag[1])*.006));
        this.drag=[e.clientX,e.clientY];this.dirty=true;
      });
      for(const kind of ['pointerup','pointercancel'])canvas.addEventListener(kind,()=>{this.drag=null;});
      canvas.addEventListener('wheel',e=>{e.preventDefault();this.zoom=Math.max(.72,Math.min(2.6,this.zoom*Math.exp(-e.deltaY*.0012)));this.dirty=true;},{passive:false});
    }
    camera(w,h,f) {
      const target=this.follow?[f.x,.25+f.height*.4,f.z]:[0,.35,0],distance=(this.follow?4.05:8.2)/this.zoom;
      const cp=Math.cos(this.pitch),view=[cp*Math.sin(this.yaw),Math.sin(this.pitch),cp*Math.cos(this.yaw)];
      const eye=add(target,times(view,distance)),right=unit(cross([0,1,0],view)),up=cross(view,right);
      const focal=Math.min(w*1.28,h*1.98);
      const project=p=>{
        const delta=sub(p,eye),depth=-dot(delta,view);
        return [w*.5+focal*dot(delta,right)/Math.max(.08,depth),h*.53-focal*dot(delta,up)/Math.max(.08,depth),depth];
      };
      return {eye,project,focal};
    }
    path(points,camera,close=true){
      const c=this.ctx,p=points.map(camera.project);
      if(p.some(v=>v[2]<.1))return false;
      c.beginPath();c.moveTo(p[0][0],p[0][1]);for(let j=1;j<p.length;j++)c.lineTo(p[j][0],p[j][1]);
      if(close)c.closePath();return true;
    }
    ring(camera,r,y,colour,width=1,alpha=1,centre=[0,0],radZ=r){
      const pts=Array.from({length:80},(_,i)=>[centre[0]+r*Math.cos(tau*i/80),y,centre[1]+radZ*Math.sin(tau*i/80)]);
      if(this.path(pts,camera)){const c=this.ctx;c.globalAlpha=alpha;c.strokeStyle=colour;c.lineWidth=width;c.stroke();c.globalAlpha=1;}
    }
    shadow(camera,x,z,rx,rz,angle,opacity){
      const cs=Math.cos(angle),sn=Math.sin(angle),c=this.ctx;
      for(let j=5;j>=1;j--){
        const s=.52+.115*j;
        const pts=Array.from({length:28},(_,i)=>{const a=tau*i/28,u=rx*s*Math.cos(a),v=rz*s*Math.sin(a);return [x+cs*u-sn*v,.009,z+sn*u+cs*v];});
        if(this.path(pts,camera)){c.fillStyle='rgba(35,49,44,'+opacity+')';c.fill();}
      }
    }
    floor(cam,f,exposure,active) {
      const c=this.ctx,round=(r,y)=>Array.from({length:96},(_,i)=>[r*Math.cos(i*tau/96),y,r*Math.sin(i*tau/96)]);
      const base=round(2.88,-.24),top=round(2.88,-.018);
      for(let i=0;i<96;i++){const j=(i+1)%96;if(this.path([base[i],base[j],top[j],top[i]],cam)){
        const az=i*tau/96;c.fillStyle=rgb([84,110,108],.78+.22*Math.cos(az-1));c.fill();c.strokeStyle=c.fillStyle;c.lineWidth=.5;c.stroke();
      }}
      if(this.path(top,cam)){c.fillStyle='#b3b99f';c.fill();}
      this.ring(cam,2.83,.00,'#d2dbc4',1.6);this.ring(cam,2.73,.002,'#889d8c',.85,.85);
      // Fine registration marks make translation and scale visible from any camera angle.
      for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){
        const x=i*.46,z=j*.46;if(x*x+z*z>6.7)continue;
        const p=cam.project([x,.003,z]);c.fillStyle='rgba(74,98,81,.29)';c.fillRect(p[0]-.65,p[1]-.65,1.3,1.3);
      }
      this.shadow(cam,-1.37,-.80,.68,.41,-.15,.065);this.shadow(cam,1.58,-1,.32,.29,.0,.064);
      this.shadow(cam,-2.08,1.05,.44,.21,-.25,.073);
      this.shadow(cam,f.x-.04,f.z+.015,.54+f.height*.15,.24+f.height*.14,f.yaw,.105-f.height*.12);
      if(active===0&&exposure>0){
        const pts=round(.85,.008).map(p=>[p[0]+1.35,p[1],p[2]-.93]);
        if(this.path(pts,cam)){c.fillStyle='rgba(255,230,150,'+(exposure*.57)+')';c.fill();}
      }
    }
    effects(items,env) {
      const k=env.active,p=env.exposure,t=env.net.tick,f=env.fly;
      if(k<0||p<=0)return;
      if(k===0){
        const lens=[1.35,.97,-.93];
        items.push({orb:true,centre:lens,radius:.22,colour:[255,226,126],alpha:.48+.5*p,both:true});
        for(let j=0;j<14;j++){const a=j*tau/14,b=(j+1)*tau/14;
          const low=q=>[lens[0]+.82*Math.cos(q),.025,lens[2]+.82*Math.sin(q)];
          face(items,[lens,low(a),low(b)],[255,227,150],[0,1,0],p*.075,true);
        }
      } else if(k===1) {
        const start=[-1.25,.46,-.82],end=[f.x,.38+f.height,f.z];
        for(let i=0;i<19;i++) {
          const u=((t-env.started)*.007+i*.137)%1,angle=i*2.4+t*.03;
          const v=mix(start,end,u),wave=Math.sin(pi*u);
          v[0]+=.17*wave*Math.cos(angle);v[1]+=.33*wave+.065*Math.sin(angle);v[2]+=.15*wave*Math.sin(angle);
          items.push({orb:true,centre:v,radius:.034+.036*wave,colour:[247,170,79],alpha:p*(.35+.65*wave),both:true});
        }
      } else {
        for(let i=0;i<17;i++) {
          const u=((t-env.started)*.023+i*.137)%1,intercept=[f.x+.6,.35+f.height,f.z-.18];
          const a=mix([-1.79,.36,.98],intercept,u);a[1]+=.12*Math.sin(i*1.72+u*3);a[2]+=.20*Math.cos(i*1.97);
          const dir=unit(sub(intercept,[-1.79,.36,.98]));
          stroke(items,a,add(a,times(dir,.15+.15*u)),'#d7fafd',.025,p*(.53+.47*Math.sin(pi*u)));
        }
      }
    }
    draw(env) {
      const canvas=this.canvas,c=this.ctx, w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
      const d=Math.min(typeof devicePixelRatio==='number'?devicePixelRatio:1,2);
      if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);}
      c.setTransform(d,0,0,d,0,0);
      const bg=c.createLinearGradient(0,0,0,h);bg.addColorStop(0,'#b7c9bd');bg.addColorStop(.65,'#d3d9c9');bg.addColorStop(1,'#afc1b5');
      c.fillStyle=bg;c.fillRect(0,0,w,h);
      const cam=this.camera(w,h,env.fly);this.floor(cam,env.fly,env.exposure,env.active);
      const items=this.objects.concat(placedFly(env.fly,env.response[2]));this.effects(items,env);
      const visible=[];
      for(const s of items){if(!s.both&&dot(s.normal,sub(cam.eye,s.centre))<=0)continue;visible.push([cam.project(s.centre)[2],s]);}
      visible.sort((a,b)=>b[0]-a[0]);
      c.lineJoin='round';c.lineCap='round';
      for(const [depth,s] of visible){
        c.globalAlpha=s.alpha;
        if(s.orb){
          const p=cam.project(s.centre),r=Math.max(1.2,s.radius*cam.focal/depth),sclr=s.colour.join(',');
          const halo=c.createRadialGradient(p[0],p[1],0,p[0],p[1],r*2.2);
          halo.addColorStop(0,'rgba('+sclr+',1)');halo.addColorStop(.36,'rgba('+sclr+',.92)');halo.addColorStop(1,'rgba('+sclr+',0)');
          c.fillStyle=halo;c.fillRect(p[0]-r*2.2,p[1]-r*2.2,r*4.4,r*4.4);
        } else if(this.path(s.points,cam,!s.line)){
          if(s.line){c.strokeStyle=s.line;c.lineWidth=Math.max(.5,s.width*cam.focal/depth);c.stroke();}
          else{c.fillStyle=s.fill;c.fill();if(s.alpha>.98){c.lineWidth=.5;c.strokeStyle=s.fill;c.stroke();}}
        }
      }
      c.globalAlpha=1;this.dirty=false;
    }
  }
  return {Renderer};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FlyWorld;
