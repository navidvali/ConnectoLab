// Rebuild the reference trials if you edit the live model. Requires only Node.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const {Network,Arena,cues}=require('../docs/assets/dynamics.js');
const folder=path.resolve(__dirname,'../docs/assets');
const context={window:{}};
for(const file of fs.readdirSync(folder).filter(x=>/^connectome-\d+\.js$/.test(x)).sort()){
  vm.runInNewContext(fs.readFileSync(path.join(folder,file),'utf8'),context);
}
const data=JSON.parse(context.window.flyLabData.join(''));
const read=(s,T)=>{const b=Buffer.from(s,'base64');return new T(b.buffer,b.byteOffset,b.byteLength/T.BYTES_PER_ELEMENT)};
const types=data.modes.find(x=>x.key==='neuropil'), home=read(types.codes,Uint16Array);
const model=data.arena, net=new Network(data.n,read(data.pairs,Uint32Array),
  read(data.pair_counts,data.count_bytes===2?Uint16Array:Uint32Array),read(model.signs,Int8Array),
  cues.map(c=>model.inputs[c.key]),model.model,model.scale,data.meta.seed??784);
const arena=new Arena(net), trials=[];
for(const k of [0,1,2,-1]){
  arena.reset(false);
  if(k>=0)arena.trigger(k);
  const rows=types.names.map(()=>[0,0,null,null]);
  for(let t=0;t<80;t++){
    arena.step();
    const slot=t%net.delay;
    for(let j=0;j<net.pendingCounts[slot];j++){
      const id=net.pending[slot][j], row=rows[home[id]], kind=net.lastKind[id]-1;
      row[kind]++;
      if(row[kind+2]===null)row[kind+2]=t;
    }
  }
  console.log(k,net.totalDriven,net.totalNetwork);
  trials.push(rows);
}
fs.writeFileSync(path.join(folder,'trials.js'),'window.flyTrials='+JSON.stringify(trials)+';\n');
