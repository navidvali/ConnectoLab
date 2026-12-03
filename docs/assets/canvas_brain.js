// Perspective renderer for browsers without WebGL. Project the same positions and
// edges once per camera or selection change, then paint only the changing spikes.
class CanvasBrain {
  constructor(canvas, count) {
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d',{alpha:false});
    this.neurons=document.createElement('canvas');
    this.wires=document.createElement('canvas');
    this.nodeCtx=this.neurons.getContext('2d');
    this.wireCtx=this.wires.getContext('2d');
    this.x=new Float32Array(count);
    this.y=new Float32Array(count);
    this.depth=new Float32Array(count);
    this.pending=false;
    this.key='';
    this.cursor=0;
  }
  prepare(s,w,h) {
    const {matrix:m,flip,pos,colour,mask}=s;
    for(const layer of [this.neurons,this.wires]){layer.width=w;layer.height=h;}
    const pixels=this.nodeCtx.createImageData(w,h), data=pixels.data;
    const focal=h/(2*Math.tan(Math.PI/8));
    for(let i=0;i<this.x.length;i++){
      const j=3*i, px=pos[j]*flip[0],py=pos[j+1]*flip[1],pz=pos[j+2]*flip[2];
      const depth=m[3]*px+m[7]*py+m[11]*pz+m[15];
      this.depth[i]=depth;
      if(depth<=.05)continue;
      const x=w*(.5+.5*(m[0]*px+m[4]*py+m[8]*pz+m[12])/depth);
      const y=h*(.5-.5*(m[1]*px+m[5]*py+m[9]*pz+m[13])/depth);
      this.x[i]=x;this.y[i]=y;
      const selected=mask&&mask[i]>.5, dim=mask&&!selected?.05:1;
      const diameter=Math.min(30,Math.max(1,s.size*.01*focal/depth*(selected?1.7:1)));
      const radius=diameter*.5, intensity=s.base*dim;
      const xa=Math.max(0,Math.floor(x-radius)),xb=Math.min(w-1,Math.floor(x+radius));
      const ya=Math.max(0,Math.floor(y-radius)),yb=Math.min(h-1,Math.floor(y+radius));
      for(let yy=ya;yy<=yb;yy++)for(let xx=xa;xx<=xb;xx++){
        const dx=(xx+.5-x)/radius,dy=(yy+.5-y)/radius;
        const a=intensity*Math.max(0,1-.8*(dx*dx+dy*dy));
        if(a<.004)continue;
        const p=4*(yy*w+xx);
        const alpha=a+(data[p+3]/255)*(1-a), mix=a/alpha;
        for(let k=0;k<3;k++)data[p+k]+=(colour[j+k]*184-data[p+k])*mix;
        data[p+3]=alpha*255;
      }
    }
    this.nodeCtx.putImageData(pixels,0,0);
    this.cursor=0;this.pending=s.indexCount>0;
  }
  trace(s) {
    const ctx=this.wireCtx,endTime=performance.now()+6;
    // Stroke short batches so even the full 3.7M-edge view stays interactive.
    const edges=s.edges;
    while(this.cursor<s.indexCount){
      const incoming=s.pin>=0&&this.cursor<s.incomingEnd;
      const boundary=incoming?s.incomingEnd:s.indexCount;
      const end=Math.min(boundary,this.cursor+512);
      ctx.beginPath();
      for(;this.cursor<end;this.cursor+=2){
        const pre=edges[this.cursor],post=edges[this.cursor+1];
        if(this.depth[pre]<=.05||this.depth[post]<=.05)continue;
        ctx.moveTo(this.x[pre],this.y[pre]);ctx.lineTo(this.x[post],this.y[post]);
      }
      ctx.strokeStyle=s.pin<0?'#93adbc':incoming?'#57eff2':'#ffba63';
      ctx.lineWidth=s.pin>=0?1.3:.8;ctx.globalAlpha=s.pin>=0?.88:s.alpha;
      ctx.stroke();
      if(performance.now()>=endTime)break;
    }
    this.pending=this.cursor<s.indexCount;
  }
  draw(s) {
    const w=this.canvas.width,h=this.canvas.height;
    const key=[w,h,s.revision,s.matrix.join(','),s.flip.join(','),s.base,s.size,s.live].join('|');
    if(key!==this.key){this.key=key;this.prepare(s,w,h);}
    if(this.pending)this.trace(s);
    const ctx=this.ctx;
    ctx.fillStyle='#05070d';ctx.fillRect(0,0,w,h);ctx.drawImage(this.wires,0,0);
    ctx.drawImage(this.neurons,0,0);
    // Put recently fired cells above fading ones so adjacent activity stays legible.
    const groups=Array.from({length:8},()=>[]);
    for(let i=0;i<s.glow.length;i++){
      if(this.depth[i]<=.05)continue;
      const v=s.glow[i], strength=Math.abs(v)*(s.mask&&s.mask[i]<.5?.05:1);
      if(strength<.085)continue;
      const level=Math.min(3,Math.floor(strength*4));
      groups[2*level+(v<0?1:0)].push(i);
    }
    for(let k=0;k<groups.length;k++){
      if(!groups[k].length)continue;
      const level=k>>1, radius=.9+.68*level;
      ctx.beginPath();
      for(const i of groups[k]){
        const x=this.x[i],y=this.y[i];ctx.moveTo(x+radius,y);ctx.arc(x,y,radius,0,2*Math.PI);
      }
      ctx.fillStyle=k%2?'#ffad58':'#60efda';ctx.globalAlpha=.26+.20*level;ctx.fill();
    }
    ctx.globalAlpha=1;
  }
}
