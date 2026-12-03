// Run with "node tests/model.cjs". Everything needed is in the distribution.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const folder=path.resolve(__dirname,'../docs/assets');
const ctx={window:{}};
const run=(file,post='')=>vm.runInNewContext(fs.readFileSync(path.join(folder,file),'utf8')+post,ctx);
for(const file of fs.readdirSync(folder).filter(f=>/^connectome-\d+\.js$/.test(f)).sort())run(file);
const data=JSON.parse(ctx.window.flyLabData.join(''));
delete ctx.window.flyLabData;
run('trials.js');run('meshes.js');run('regions.js',';window.regions=FlyRegions');
const {cues,Arena,Network}=require('../docs/assets/dynamics.js');
const unpack=(s,T)=>{const b=Buffer.from(s,'base64');return new T(b.buffer,b.byteOffset,b.length/T.BYTES_PER_ELEMENT);};
const model=data.arena,info=data.modes.find(m=>m.key==='neuropil');
const home=unpack(info.codes,Uint16Array),pairs=unpack(data.pairs,Uint32Array);
assert.equal(new Set(data.root_ids).size,data.n);
assert(data.root_ids.every(x=>/^720575940\d{9}$/.test(x)));
assert.equal(Object.keys(ctx.window.flyMeshes).length,78);
let vertices=0;
for(const [name,[v,f]] of Object.entries(ctx.window.flyMeshes)){
  assert(info.names.includes(name),name);
  assert.notEqual(ctx.window.regions.describe(name).label,'Unassigned');
  const xyz=unpack(v,Float32Array),tris=unpack(f,Uint16Array);
  vertices+=xyz.length/3;
  assert(xyz.every(Number.isFinite)&&tris.every(i=>i<xyz.length/3));
}
const net=new Network(data.n,pairs,unpack(data.pair_counts,data.count_bytes===2?Uint16Array:Uint32Array),
  unpack(model.signs,Int8Array),cues.map(c=>model.inputs[c.key]),model.model,model.scale,data.meta.seed??784);
const arena=new Arena(net), log=new ctx.window.regions.Log(net,home,info.names);
console.log(vertices,'vertices in 78 atlas regions,',data.n,'cells,',pairs.length/2,'directed pairs.');
for(let k=0;k<4;k++){
  arena.reset(false);log.reset();log.mark(0,k);
  if(k<3)arena.trigger(k);
  for(let j=0;j<80;j++){
    arena.step();log.take();
    const slot=j%net.delay;
    for(let e=0;e<net.pendingCounts[slot];e++){
      const i=net.pending[slot][e],s=log.sample(i,j);
      assert.equal(s.kind,net.lastKind[i]);
      if(s.kind===2)assert(s.v>=net.params.v_thresh);
    }
  }
  const totals=log.sum(80),expected=ctx.window.flyTrials[k];
  for(const [id,row] of expected.entries()){
    for(let type=0;type<2;type++){
      assert.equal(totals[2*id+type],row[type]);
      assert.equal(log.first[2*id+type],row[type+2]??-1);
    }
  }
  assert.equal(totals.reduce((a,b)=>a+b,0),net.totalDriven+net.totalNetwork);
  if(k===3)assert.equal(net.totalDriven+net.totalNetwork,0);
  console.log(cues[k]?.label||'Quiet',net.totalDriven,'forced,',net.totalNetwork,'threshold spikes');
}
net.weight.fill(0);
for(let k=0;k<3;k++){
  arena.reset(false);arena.trigger(k);
  for(let t=0;t<80;t++)arena.step();
  assert(net.totalDriven>0);assert.equal(net.totalNetwork,0);
}
console.log('Every region and latency matched. Removing all connection weights eliminated threshold spikes.');
