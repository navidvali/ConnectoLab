// Fixed 1 ms LIF updates on the displayed FlyWire subgraph. All indices also index the renderer.
const FlyDynamics = (() => {
  const cues = [
    {key:'light', label:'Light flash', input:'Photoreceptors', action:'Orienting to light', source:[1.62,-1.03], duration:100, hz:145},
    {key:'odour', label:'Fruit odour', input:'Olfactory neurons', action:'Tracking odour', source:[-1.25,-0.82], duration:155, hz:180},
    {key:'wind', label:'Air puff', input:'Wind-sensitive neurons', action:'Turning from airflow', source:[-2.02,1.06], duration:82, hz:175}
  ];
  const historySize=160, rasterRows=28, arenaRadius=2.53;
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

  class Network {
    constructor(n, pairs, synapses, signs, inputs, params, scale, seed) {
      this.n=n; this.inputs=inputs; this.params=params; this.seed=seed;
      this.size=inputs.map(group=>group.left.length+group.right.length+group.midline.length);
      this.row=new Uint32Array(n+1);
      for(let e=0;e<pairs.length;e+=2)this.row[pairs[e]+1]++;
      for(let i=1;i<=n;i++)this.row[i]+=this.row[i-1];
      const cursor=this.row.slice(0,n);
      this.post=new Uint32Array(synapses.length);
      this.weight=new Float32Array(synapses.length);
      for(let e=0;e<synapses.length;e++){
        const pre=pairs[2*e], j=cursor[pre]++;
        this.post[j]=pairs[2*e+1];this.weight[j]=signs[pre]*scale*synapses[e];
      }
      // Direct partners of sensory neurons supply an activity readout for the movement model.
      this.relayMask=new Uint8Array(n);
      this.inputs.forEach((group,k)=>{
        for(const indices of [group.left,group.right,group.midline])for(const i of indices){
          for(let j=this.row[i];j<this.row[i+1];j++)if(this.weight[j]!==0)this.relayMask[this.post[j]]|=1<<k;
        }
      });
      this.voltage=new Float32Array(n);this.conductance=new Float32Array(n);
      this.refractory=new Int32Array(n);this.force=new Uint8Array(n);
      this.lastSpike=new Int32Array(n);this.lastKind=new Uint8Array(n);this.counts=new Uint32Array(n);
      this.delay=Math.max(1,Math.round(params.delay_ms));this.decay=Math.exp(-1/params.tau_syn);
      this.pending=Array.from({length:this.delay},()=>new Uint32Array(n));
      this.pendingCounts=new Uint32Array(this.delay);
      this.history=new Uint32Array(historySize*2);
      this.raster=new Uint16Array(historySize*rasterRows*2);
      this.relay=new Uint32Array(cues.length);this.glowLut=new Float32Array(256);
      this.reset();
    }
    reset(){
      this.tick=0; this.randomState=(this.seed>>>0)||0x78192ab;
      this.voltage.fill(this.params.v_rest);this.conductance.fill(0);this.refractory.fill(0);
      this.samples?.fill(0);this.force.fill(0);this.lastSpike.fill(-1000000);this.lastKind.fill(0);this.counts.fill(0);
      this.pendingCounts.fill(0);this.history.fill(0);this.raster.fill(0);
      this.relay.fill(0);this.driven=0;this.network=0;this.totalDriven=0;this.totalNetwork=0;
    }
    random(){
      let x=this.randomState; x^=x<<13;x^=x>>>17;x^=x<<5;this.randomState=x>>>0;
      return this.randomState/4294967296;
    }
    drive(ids,probability){
      for(const id of ids)if(this.random()<probability)this.force[id]=1;
    }
    step(cue=-1, exposure=0, lateral=0){
      const t=this.tick,slot=t%this.delay,queue=this.pending[slot],oldSize=this.pendingCounts[slot];
      const v=this.voltage,g=this.conductance,targets=this.post,w=this.weight,p=this.params;
      for(let k=0;k<oldSize;k++){
        const pre=queue[k];for(let j=this.row[pre];j<this.row[pre+1];j++)g[targets[j]]+=w[j];
      }
      if(cue>=0&&exposure>0){
        const group=this.inputs[cue],prob=cues[cue].hz*exposure/1000;
        this.drive(group.left,Math.min(1,prob*(1-.55*lateral)));
        this.drive(group.right,Math.min(1,prob*(1+.55*lateral)));
        this.drive(group.midline,Math.min(1,prob));
      }
      const bin=t%historySize, offset=bin*rasterRows*2, invTau=1/p.tau_m;
      this.raster.fill(0,offset,offset+rasterRows*2);
      this.driven=0;this.network=0;this.relay.fill(0);
      // Quantized pre-reset voltage and two event bits per cell, only in the inspector build.
      const sampleStart=this.samples ? (t%this.sampleWindow)*this.n : 0;
      let emitted=0;
      for(let i=0;i<this.n;i++){
        const free=this.refractory[i]<=t;
        if(free)v[i]+=(p.v_rest-v[i]+g[i])*invTau;
        g[i]*=this.decay;
        const forced=this.force[i];
        const kind=forced ? 1 : (free && v[i]>=p.v_thresh ? 2 : 0);
        if(this.samples){
          const mv=clamp(Math.round(v[i]*10),-8192,8191);
          this.samples[sampleStart+i]=mv*4+kind;
        }
        if(!kind)continue;
        this.force[i]=0;v[i]=p.v_reset;this.refractory[i]=t+Math.ceil(p.t_ref);
        queue[emitted++]=i;this.lastSpike[i]=t;this.lastKind[i]=forced?1:2;this.counts[i]++;
        const band=offset+Math.floor(i*rasterRows/this.n)*2+(forced?0:1);
        if(this.raster[band]<65535)this.raster[band]++;
        if(forced)this.driven++;
        else {
          this.network++;const mask=this.relayMask[i];
          for(let k=0;mask&&k<cues.length;k++)if(mask&(1<<k))this.relay[k]++;
        }
      }
      this.pendingCounts[slot]=emitted;this.history[2*bin]=this.driven;this.history[2*bin+1]=this.network;
      this.totalDriven+=this.driven;this.totalNetwork+=this.network;this.tick++;
    }
    windowCounts(ms=25){
      let a=0,b=0;
      for(let t=Math.max(0,this.tick-Math.min(historySize,ms));t<this.tick;t++){
        const j=2*(t%historySize);a+=this.history[j];b+=this.history[j+1];
      }
      return [a,b];
    }
    glow(out,tau){
      if(this.glowTau!==tau){
        for(let i=0;i<this.glowLut.length;i++)this.glowLut[i]=Math.exp(-i/tau);
        this.glowTau=tau;
      }
      for(let i=0;i<this.n;i++){
        const age=this.tick-1-this.lastSpike[i],value=(age<0||age>=256)?0:this.glowLut[age];
        out[i]=this.lastKind[i]===1?-value:value;
      }
    }
  }

  class Arena {
    constructor(net){
      this.net=net;this.cycle=[1,0,2].filter(i=>net.size[i]>0);
      this.reset(true);
    }
    reset(auto=this.auto){
      this.net.reset();this.auto=auto;this.sequence=0;this.nextCue=8;
      this.active=-1;this.started=0;this.until=0;this.exposure=0;
      this.lastExposure=[-1e6,-1e6,-1e6];this.response=[0,0,0];
      this.fly={x:.24,z:.30,yaw:-.54,height:0,speed:0,gait:0};
      this.action='Exploring';
    }
    trigger(index,manual=true){
      if(index<0||!this.net.size[index])return;
      if(manual)this.auto=false;
      this.active=index;this.started=this.net.tick;this.until=this.started+cues[index].duration;
      this.nextCue=this.until+80;
    }
    clear(){
      this.auto=false;this.active=-1;this.exposure=0;this.until=this.net.tick;
    }
    setAuto(on){
      this.auto=on;
      if(on&&this.active<0)this.nextCue=this.net.tick+1;
    }
    step(){
      const t=this.net.tick, f=this.fly;
      if(this.active>=0&&t>=this.until)this.active=-1;
      if(this.auto&&this.cycle.length&&this.active<0&&t>=this.nextCue){
        this.trigger(this.cycle[this.sequence++%this.cycle.length],false);
      }
      let lateral=0;
      this.exposure=0;
      if(this.active>=0){
        const c=cues[this.active],dx=c.source[0]-f.x,dz=c.source[1]-f.z,d=Math.hypot(dx,dz);
        lateral=clamp((-dx*Math.sin(f.yaw)+dz*Math.cos(f.yaw))/Math.max(.12,d),-1,1);
        const onset=Math.min(1,(t-this.started+1)/(this.active===1?22:5)),fall=Math.min(1,(this.until-t)/12);
        const strength=(this.active===2?.9:1)/(1+.085*d*d);
        this.exposure=clamp(strength*onset*fall,0,1);this.lastExposure[this.active]=t;
      }
      this.net.step(this.active,this.exposure,lateral);
      for(let k=0;k<cues.length;k++){
        const recent=Math.exp(-(t-this.lastExposure[k])/44);
        const input=k===this.active?this.net.driven:0;
        const signal=(.60*input+.85*this.net.relay[k]*recent)/Math.max(1,this.net.size[k]*.052);
        const target=1-Math.exp(-signal);
        this.response[k]+=(target-this.response[k])*(target>this.response[k]?.105:.035);
      }
      const [light,odour,wind]=this.response;
      let steering=.0024*Math.sin(.023*t+.6)+.0013*Math.sin(.037*t);
      for(let k=0;k<cues.length;k++){
        const s=cues[k].source, dx=s[0]-f.x,dz=s[1]-f.z;
        const desired=Math.atan2(dz,dx)+(k===2?Math.PI:0);
        const angle=Math.atan2(Math.sin(desired-f.yaw),Math.cos(desired-f.yaw));
        steering+=this.response[k]*clamp(angle,-1,1)*[.028,.035,.070][k];
      }
      const radius=Math.hypot(f.x,f.z);
      if(radius>arenaRadius-.48){
        const inward=Math.atan2(-f.z,-f.x)-f.yaw;
        steering+=clamp(Math.atan2(Math.sin(inward),Math.cos(inward)),-1,1)*.13*(radius-arenaRadius+.48)/.48;
      }
      f.yaw+=clamp(steering,-.12,.12);
      const distFruit=Math.hypot(f.x-cues[1].source[0],f.z-cues[1].source[1]);
      const desired=.0023+.0065*light+.0070*odour*Math.min(1,distFruit/1.3)+.021*wind;
      f.speed+=(desired-f.speed)*.09;
      f.x+=Math.cos(f.yaw)*f.speed;f.z+=Math.sin(f.yaw)*f.speed;
      const outside=Math.hypot(f.x,f.z)/arenaRadius;
      if(outside>1){f.x/=outside;f.z/=outside;}
      f.height+=(wind*.27-f.height)*.09;f.gait+=f.speed*12;
      const peak=Math.max(...this.response);
      this.action=peak<.07?'Exploring':cues[this.response.indexOf(peak)].action;
    }
  }
  return {Network,Arena,cues,historySize,rasterRows};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FlyDynamics;
