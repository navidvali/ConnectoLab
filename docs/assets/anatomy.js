// Tissue, skeletons and contact sites share one FAFB frame, in micrometres.
// The z-buffer is cached between camera changes. Neural activity only recolours it.
const FlyAnatomy = (()=>{
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const TAU=2*Math.PI;
  function meshFor(id, name, data, decode){
    const v=decode(data[0],Float32Array), faces=decode(data[1],Uint16Array);
    const normals=new Float32Array(v.length), centre=[0,0,0];
    for(let i=0;i<v.length;i++)centre[i%3]+=v[i]*3/v.length;
    for(let j=0;j<faces.length;j+=3){
      const a=faces[j]*3,b=faces[j+1]*3,c=faces[j+2]*3;
      const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2];
      const u=v[c]-v[a],q=v[c+1]-v[a+1],r=v[c+2]-v[a+2];
      for(const k of [a,b,c]){
        normals[k]+=y*r-z*q;normals[k+1]+=z*u-x*r;normals[k+2]+=x*q-y*u;
      }
    }
    for(let j=0;j<v.length;j+=3){
      const norm=Math.hypot(normals[j],normals[j+1],normals[j+2])||1;
      normals[j]/=norm;normals[j+1]/=norm;normals[j+2]/=norm;
    }
    const info=FlyRegions.describe(name);
    return {id,name,info,v,faces,normals,centre,screen:new Float32Array(v.length),light:new Float32Array(v.length/3)};
  }
  class View{
    constructor(canvas,names,decode,select,hover,changed){
      this.canvas=canvas;this.ctx=canvas.getContext('2d');
      this.meshes=[];this.names=names;this.changed=changed;
      names.forEach((name,id)=>{if(window.flyMeshes[name])this.meshes.push(meshFor(id,name,window.flyMeshes[name],decode));});
      delete window.flyMeshes;
      this.buffer=document.createElement('canvas');this.pen=this.buffer.getContext('2d');
      this.mode='atlas';this.lines=[];this.sites=[];this.which=-1;this.reset();
      this.labels=[];this.hover=-1;this.gesture=null;
      canvas.addEventListener('contextmenu',e=>e.preventDefault());
      canvas.addEventListener('pointerdown',e=>{
        canvas.setPointerCapture(e.pointerId);
        this.gesture={x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===2,moved:0};
        hover(-1);this.hover=-1;
      });
      canvas.addEventListener('pointermove',e=>{
        const g=this.gesture;
        if(!g){
          if(this.mode!=='atlas')return;
          const id=this.hit(e);
          if(id!==this.hover){this.hover=id;changed();}
          hover(id,e);return;
        }
        const dx=e.clientX-g.x,dy=e.clientY-g.y;
        g.x=e.clientX;g.y=e.clientY;g.moved+=Math.hypot(dx,dy);
        if(g.pan){this.pan[0]+=dx;this.pan[1]+=dy;}
        else {this.yaw-=dx*.008;this.pitch=clamp(this.pitch+dy*.008,-1.57,1.57);}
        changed();
      });
      canvas.addEventListener('pointerleave',()=>{hover(-1);this.hover=-1;changed();});
      canvas.addEventListener('pointercancel',()=>{this.gesture=null;});
      canvas.addEventListener('pointerup',e=>{
        const click=this.gesture&&this.gesture.moved<4&&!this.gesture.pan;
        this.gesture=null;
        if(click&&this.mode==='atlas'){hover(-1);select(this.hit(e));}
        if(click&&this.mode==='circuit'&&this.sites.length){
          const [x,y]=this.cursor(e);let best=-1,dist=16*this.dpr;
          this.sites.forEach((s,i)=>{
            const xy=this.project(s[3],s[4],s[5]),d=Math.hypot(x-xy[0],y-xy[1]);
            if(d<dist){best=i;dist=d;}
          });
          if(best>=0)this.focusSite(best);
        }
      });
      canvas.addEventListener('wheel',e=>{e.preventDefault();this.scaleBy(Math.exp(-e.deltaY*.0014));},{passive:false});
    }
    cursor(e){
      const r=this.canvas.getBoundingClientRect();
      return [(e.clientX-r.left)*this.dpr,(e.clientY-r.top)*this.dpr];
    }
    hit(e){
      if(!this.ids)return -1;
      const [x,y]=this.cursor(e);
      for(const b of this.labels)if(x>=b.x&&x<=b.x+b.w&&Math.abs(y-b.y)<13*this.dpr)return b.id;
      return this.ids[Math.floor(y)*this.w+Math.floor(x)]??-1;
    }
    reset(){
      this.centre=[491,248,145];this.range=866;
      this.yaw=0;this.pitch=0;this.zoom=1;this.pan=[0,0];this.key='';
      if(this.mode==='circuit')this.fit();
      this.changed();
    }
    scaleBy(factor){this.zoom=clamp(this.zoom*factor,.35,180);this.changed();}
    fit(){
      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
      function include(p){
        for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k]);}
      }
      for(const line of this.lines)for(const p of line.nodes)include(p);
      for(const s of this.sites)include(s.slice(3,6));
      if(!isFinite(lo[0]))return;
      this.centre=lo.map((v,i)=>(v+hi[i])*.5);
      this.range=Math.max(2,...lo.map((v,i)=>hi[i]-v))*1.2;
      this.zoom=1;this.pan=[0,0];this.key='';
    }
    focusSite(i){
      if(!this.sites.length)return;
      this.which=(i+this.sites.length)%this.sites.length;
      const s=this.sites[this.which];
      this.centre=s.slice(3,6);this.pan=[0,0];this.zoom=1;this.pitch=0;
      this.yaw=Math.atan2(s[8]-s[2],s[6]-s[0]);
      this.range=Math.max(2,Math.hypot(s[6]-s[0],s[7]-s[1],s[8]-s[2])*5);
      this.key='';this.changed();
    }
    project(x,y,z){
      const m=this.matrix,c=this.centre;
      x-=c[0];y-=c[1];z-=c[2];
      return [this.ox+this.scale*(m[0]*x+m[2]*z),
        this.oy+this.scale*(m[3]*x+m[4]*y+m[5]*z),m[6]*x+m[7]*y+m[8]*z];
    }
    camera(state){
      const {canvas}=this,d=Math.min(window.devicePixelRatio||1,1.7,1250/Math.max(1,canvas.clientWidth));
      const w=Math.max(1,Math.round(canvas.clientWidth*d)),h=Math.max(1,Math.round(canvas.clientHeight*d));
      if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h;}
      this.w=w;this.h=h;this.dpr=d;
      const cy=Math.cos(this.yaw),sy=Math.sin(this.yaw),cp=Math.cos(this.pitch),sp=Math.sin(this.pitch);
      this.matrix=[cy,0,sy,sp*sy,cp,-sp*cy,-cp*sy,sp,cp*cy];
      this.ox=w/2+this.pan[0]*d;this.oy=h*.5+this.pan[1]*d;
      const atlas=this.mode==='atlas';
      this.scale=this.zoom*Math.min(w*.965,h*(atlas?1.67:.87))/this.range;
      this.separation=atlas&&!state.solo?state.spread:0;
      this.scale/=1+this.separation*.91;
      const key=[w,h,this.mode,this.centre.join(),this.range,this.yaw,this.pitch,this.zoom,this.pan.join(),
        this.separation,state.region,state.side,state.solo,state.borders].join('|');
      if(key!==this.key){
        this.key=key;
        if(atlas)this.rasterize(state);
        else this.branches();
        this.renderScale=this.scale;
      }else this.scale=this.renderScale;
    }
    rasterize(state){
      const {w,h,matrix:m}=this,area=w*h;
      this.img=this.ctx.createImageData(w,h);
      this.pixels=new Uint32Array(this.img.data.buffer);
      this.lut=new Uint32Array((this.names.length+1)*256);
      this.shadeIndex=new Uint16Array(area);
      if(!this.ids||this.ids.length!==area){
        this.ids=new Int16Array(area);this.under=new Int16Array(area);
        this.depth=new Float32Array(area);this.back=new Float32Array(area);
        this.light=new Float32Array(area);this.shade=new Float32Array(area);
      }
      this.ids.fill(-1);this.under.fill(-1);this.depth.fill(Infinity);this.back.fill(Infinity);
      const chosen=this.meshes.find(r=>r.id===state.region);
      if(chosen&&state.solo){
        this.centre=chosen.centre.slice();
        let radius=0;
        for(let k=0;k<chosen.v.length;k+=3)radius=Math.max(radius,Math.hypot(chosen.v[k]-this.centre[0],chosen.v[k+1]-this.centre[1],chosen.v[k+2]-this.centre[2]));
        this.scale=this.zoom*Math.min(w,h)*.39/Math.max(1,radius);
      }
      for(const model of this.meshes){
        const {v,normals:n,screen:p,centre,light,faces,id,info}=model;
        model.visible=state.solo&&chosen?id===state.region:!state.side||!info.side||state.side===info.side;
        if(!model.visible)continue;
        const offset=centre.map((c,k)=>state.solo?0:this.separation*(c-[520,245,135][k])*1.25);
        model.offset=offset;model.anchor=this.project(...centre.map((c,k)=>c+offset[k]));
        const priority=(state.region===id?-1400:0);
        for(let i=0;i<v.length;i+=3){
          const x=v[i]+offset[0]-this.centre[0],y=v[i+1]+offset[1]-this.centre[1],z=v[i+2]+offset[2]-this.centre[2];
          p[i]=this.ox+this.scale*(m[0]*x+m[2]*z);
          p[i+1]=this.oy+this.scale*(m[3]*x+m[4]*y+m[5]*z);
          p[i+2]=m[6]*x+m[7]*y+m[8]*z+priority;
          let nx=n[i]*m[0]+n[i+2]*m[2],ny=n[i]*m[3]+n[i+1]*m[4]+n[i+2]*m[5];
          let nz=n[i]*m[6]+n[i+1]*m[7]+n[i+2]*m[8];
          if(nz>0){nx=-nx;ny=-ny;nz=-nz;}
          const diffuse=Math.max(0,-nx*.4-ny*.64-nz*.66);
          const gloss=Math.pow(Math.max(0,-nx*.22-ny*.34-nz*.91),24);
          light[i/3]=.26+.6*diffuse+.27*gloss+.31*Math.pow(1+nz,3);
        }
        for(let i=0;i<faces.length;i+=3)this.triangle(id,p,light,faces[i],faces[i+1],faces[i+2]);
      }
      const {ids,depth,shade,light}=this;
      const r=Math.max(2,Math.round(4*this.dpr));
      const offsets=[-r,r,-w*r,w*r,-r*w-r,r*w+r,r*w-r,-r*w+r];
      for(let j=0;j<area;j++){
        const id=ids[j];if(id<0)continue;
        let occlusion=0;
        for(let k=0;k<offsets.length;k++)if(depth[j+offsets[k]]<depth[j]-2)occlusion++;
        const edge=ids[j-1]!==id||ids[j+1]!==id||ids[j-w]!==id||ids[j+w]!==id;
        shade[j]=edge&&state.borders?1.19:light[j]*(1-occlusion*.052);
        this.shadeIndex[j]=((id+1)<<8)+Math.min(255,Math.round(160*shade[j]));
      }
    }
    triangle(id,p,light,a,b,c){
      const {w,h,depth,ids,under,back}=this;
      const ax=p[3*a],ay=p[3*a+1],az=p[3*a+2],bx=p[3*b],by=p[3*b+1],cx=p[3*c],cy=p[3*c+1];
      const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)));
      const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(h-1,Math.floor(Math.max(ay,by,cy)));
      if(x1<x0||y1<y0)return;
      const area=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);if(Math.abs(area)<1e-7)return;
      const ux=(by-cy)/area,uy=(cx-bx)/area,vx=(cy-ay)/area,vy=(ax-cx)/area;
      for(let y=y0;y<=y1;y++){
        let u=ux*(x0-cx)+uy*(y-cy),v=vx*(x0-cx)+vy*(y-cy);
        for(let x=x0;x<=x1;x++,u+=ux,v+=vx){
          if(u<0||v<0||u+v>1)continue;
          const j=y*w+x,t=1-u-v,z=u*az+v*p[b*3+2]+t*p[c*3+2];
          if(z<depth[j]){
            if(ids[j]!==id){under[j]=ids[j];back[j]=depth[j];}
            depth[j]=z;ids[j]=id;this.light[j]=u*light[a]+v*light[b]+t*light[c];
          }else if(id!==ids[j]&&z<back[j]){under[j]=id;back[j]=z;}
        }
      }
    }
    draw(state){
      if(this.mode==='atlas'&&!state.solo)this.centre=[491,248,145];
      this.camera(state);
      const {ctx,w,h,dpr:d,ids,under,shade}=this;
      ctx.clearRect(0,0,w,h);
      if(this.mode==='circuit'){this.drawPair(state);return;}
      const colours=[];
      for(const model of this.meshes){
        const id=model.id, focus=id===state.region||id===this.hover;
        const active=state.heat[id]||0, amber=state.ratio[id]||0;
        const intensity=state.paint==='structure'?0:active;
        const family=state.paint==='structure'?anatomyColour(model.name):[142,163,194];
        const hot=[58+197*amber,246-68*amber,211-136*amber];
        const dim=focus?1.21:state.region>=0?.48:1;
        colours[id]=family.map((v,k)=>(v+(hot[k]-v)*intensity)*dim*(1+intensity*.33));
      }
      const out=this.img.data,alpha=state.opacity;
      if(alpha===1){
        // A packed colour table lets the usual opaque view reuse the depth pass.
        const {lut,shadeIndex,pixels}=this;
        const rgba=new Uint8ClampedArray(lut.buffer);
        for(const {id} of this.meshes){
          const [r,g,b]=colours[id],base=(id+1)*1024;
          for(let j=0;j<256;j++){
            const k=base+4*j,v=j/160;
            rgba[k]=r*v;rgba[k+1]=g*v;rgba[k+2]=b*v;rgba[k+3]=255;
          }
        }
        for(let j=0;j<pixels.length;j++)pixels[j]=lut[shadeIndex[j]];
      }else for(let i=0;i<ids.length;i++){
        const id=ids[i];if(id<0)continue;
        const j=4*i,col=colours[id],back=colours[under[i]];
        const mix=back?(1-alpha)*.82:0;
        const value=shade[i];
        for(let k=0;k<3;k++)out[j+k]=value*(col[k]+(back?(back[k]-col[k])*mix:0));
        out[j+3]=255*(id===state.region?1:alpha);
      }
      ctx.putImageData(this.img,0,0);
      if(state.centres&&state.dots&&state.paint!=='structure'){
        const xyz=state.centres;
        for(const index of state.firing){
          const i=3*index;
          if(!Number.isFinite(xyz[i]))continue;
          const model=state.byId[state.home[index]];
          if(!model?.visible||(state.region>=0&&model.id!==state.region))continue;
          const v=state.glow[index];if(Math.abs(v)<.18)continue;
          const off=model.offset,[x,y]=this.project(xyz[i]+off[0],xyz[i+1]+off[1],xyz[i+2]+off[2]);
          ctx.globalAlpha=Math.abs(v);ctx.fillStyle=v<0?'#ffd186':'#a1fff1';
          ctx.beginPath();ctx.arc(x,y,d*(.8+Math.abs(v)*2),0,TAU);ctx.fill();
        }
        ctx.globalAlpha=1;
      }
      this.labels=[];
      if(state.labels)this.annotate(state);
      this.scaleBar();
    }
    annotate(s){
      const {ctx,w,h,dpr:d}=this;
      const preferred=['AL_L','AL_R','ME_L','ME_R','LH_L','LH_R','SAD','EB'];
      const ranked=this.meshes.filter(r=>r.visible).map(r=>{
        const special=r.id===s.region||r.id===this.hover;
        return {r,weight:(special?100:0)+(s.heat[r.id]||0)*10+(preferred.includes(r.name)?1/(preferred.indexOf(r.name)+1):0)};
      }).filter(x=>x.weight>0).sort((a,b)=>b.weight-a.weight);
      ctx.font='500 '+Math.round((w/d<540?11:12)*d)+'px system-ui';
      const small=w/d<570;
      const groups=[[],[]];
      for(const {r} of ranked){
        const [x,y]=r.anchor;
        if(x<0||x>w||y<0||y>h)continue;
        const group=groups[x<w/2?0:1];if(group.length<(small?2:3))group.push(r);
      }
      for(let side=0;side<2;side++){
        const group=groups[side].sort((a,b)=>a.anchor[1]-b.anchor[1]);
        for(let i=0;i<group.length;i++){
          const r=group[i], [x,y]=r.anchor;
          const txt=small||r.info.label.length>17?r.name:r.info.label+(r.info.side?' · '+r.info.side[0]:'');
          const tw=ctx.measureText(txt).width+14*d;
          const tx=side?w-tw-12*d:12*d;
          const ty=group.length===1?62*d:i===0?55*d:i===group.length-1?h-59*d:h*.5;
          const ink=r.id===s.region?'#ffffff':s.heat[r.id]>0?(s.ratio[r.id]>.5?'#ffc16d':'#74eedc'):'#c2cfe4';
          ctx.strokeStyle=ink;ctx.globalAlpha=.5;ctx.lineWidth=d*.9;
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(side?1:-1)*12*d,ty);ctx.lineTo(tx+tw/2,ty);ctx.stroke();
          ctx.globalAlpha=1;ctx.fillStyle=ink;ctx.beginPath();ctx.arc(x,y,2.7*d,0,TAU);ctx.fill();
          ctx.fillStyle='#0d1729eb';ctx.fillRect(tx,ty-11*d,tw,22*d);
          ctx.fillStyle=ink;ctx.fillText(txt,tx+7*d,ty+4*d);
          this.labels.push({id:r.id,x:tx,y:ty,w:tw});
        }
      }
    }
    scaleBar(){
      if(this.mode==='atlas'&&this.separation>0)return;
      const {ctx,scale,h,w,dpr:d}=this;
      const target=65*d/scale,exp=10**Math.floor(Math.log10(target));
      const length=[5,2,1].find(v=>v*exp<=target)*exp;
      const x=w-16*d,y=h-14*d;
      ctx.fillStyle='#c1cde0';ctx.fillRect(x-length*scale,y,length*scale,1.5*d);
      ctx.font=Math.round(11*d)+'px system-ui';ctx.textAlign='right';
      ctx.fillText(Number(length.toPrecision(3))+' µm',x,y-5*d);ctx.textAlign='left';
    }
    branches(){
      const {w,h,pen,dpr:d}=this;
      this.buffer.width=w;this.buffer.height=h;
      pen.lineCap='round';
      for(const {nodes,colour} of this.lines){
        const xy=nodes.map(p=>this.project(p[0],p[1],p[2]));
        const batches=Array.from({length:12},()=>[]);
        for(let j=0;j<nodes.length;j++){
          const index=nodes[j][4];if(index<0)continue;
          const a=xy[j],b=xy[index];
          if(Math.max(a[0],b[0])<0||Math.max(a[1],b[1])<0||Math.min(a[0],b[0])>w||Math.min(a[1],b[1])>h)continue;
          const width=clamp(Math.round(Math.max(0,nodes[j][3])*2*this.scale/d*2),0,11);
          batches[width].push(a,b);
        }
        pen.strokeStyle=colour;
        for(let k=0;k<batches.length;k++){
          const part=batches[k];if(!part.length)continue;
          pen.beginPath();for(let i=0;i<part.length;i+=2){pen.moveTo(part[i][0],part[i][1]);pen.lineTo(part[i+1][0],part[i+1][1]);}
          pen.globalAlpha=.76;pen.lineWidth=(.85+.44*k)*d;pen.stroke();
          pen.globalAlpha=.24;pen.lineWidth=(.35+.17*k)*d;pen.strokeStyle='#fff';pen.stroke();pen.strokeStyle=colour;
        }
      }
      pen.globalAlpha=1;
    }
    drawPair(s){
      const {ctx,w,h,dpr:d}=this;
      ctx.drawImage(this.buffer,0,0);
      if(!this.lines.length&&!this.sites.length){
        ctx.fillStyle='#c8d7ec';ctx.textAlign='center';ctx.font='500 '+Math.round(14*d)+'px system-ui';
        ctx.fillText('Select a neuron and load its local data',w/2,h/2);ctx.textAlign='left';return;
      }
      const pulse=s.pulse;
      for(let j=0;j<this.sites.length;j++){
        const site=this.sites[j], c=this.project(site[3],site[4],site[5]);
        if(c[0]<-50||c[0]>w+50||c[1]<-50||c[1]>h+50)continue;
        const active=this.which===j, radius=clamp(Math.cbrt(site[9])*.24,1.8,7)*d*(active?1.6:1);
        ctx.strokeStyle=active?'#fff':'#f4bb7b';ctx.lineWidth=1.3*d;
        const a=this.project(site[0],site[1],site[2]),b=this.project(site[6],site[7],site[8]);
        ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(c[0],c[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
        if(pulse>0){
          const halo=ctx.createRadialGradient(c[0],c[1],0,c[0],c[1],radius*4);
          halo.addColorStop(0,'rgba(255,206,117,'+pulse+')');halo.addColorStop(1,'rgba(255,167,92,0)');
          ctx.fillStyle=halo;ctx.fillRect(c[0]-4*radius,c[1]-4*radius,8*radius,8*radius);
        }
        for(const [pt,color,size] of [[a,'#cbadff',.7],[b,'#7fceff',.7],[c,'#ffbc6e',1]]){
          ctx.fillStyle=color;ctx.beginPath();ctx.arc(pt[0],pt[1],radius*size,0,TAU);ctx.fill();
        }
        if(active){
          ctx.beginPath();ctx.arc(c[0],c[1],radius+4*d,0,TAU);ctx.stroke();
          if(Math.hypot(a[0]-b[0],a[1]-b[1])>70*d){
            ctx.font='bold '+Math.round(12*d)+'px system-ui';
            ctx.fillStyle='#e5d8ff';ctx.fillText('Pre',a[0]-26*d,a[1]-9*d);
            ctx.fillStyle='#b4e2ff';ctx.fillText('Post',b[0]+6*d,b[1]-9*d);
          }
        }
      }
      this.scaleBar();
    }
  }
  function anatomyColour(name){
    const k=name.replace(/_[LR]$/,'');
    if(['LA','ME','AME','LO','LOP','AOTU','OCG'].includes(k))return [128,182,236];
    if(['AL','LH'].includes(k))return [249,168,121];
    if(k.startsWith('MB_'))return [217,165,233];
    if(['AMMC','SAD','WED'].includes(k))return [106,225,200];
    if(['PB','EB','FB','NO','BU','LAL'].includes(k))return [236,201,119];
    return [160,177,197];
  }
  return {View};
})();
