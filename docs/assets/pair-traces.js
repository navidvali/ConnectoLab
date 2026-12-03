// The static site can inspect a pair directly from the bundled graph and event history.
function plotPair(canvas, rows, log, network, weight, count) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width*dpr) || canvas.height !== Math.round(height*dpr)) {
    canvas.width = Math.round(width*dpr);
    canvas.height = Math.round(height*dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,width,height);
  const small = width < 520;
  const pad = small ? 14 : 28;
  const duration = FlyRegions.traceLength;
  const threshold = network.params.v_thresh;
  const start = network.tick - duration;
  const span = width - 2*pad;
  const rowHeight = (height - 102) / rows.length;
  const muted = '#a6b9d0';
  function label(text,x,y,colour,size,align='left',limit=span) {
    ctx.fillStyle=colour;
    ctx.font='500 '+size+'px system-ui';
    ctx.textAlign=align;
    ctx.fillText(text,x,y,limit);
  }
  const title = rows.length === 2
    ? count+' synapses   ·   Weight '+(weight>0?'+':'')+weight.toFixed(3)+'   ·   Delay '+network.delay+' ms'
    : 'Single neuron';
  label(title,pad,58,'#e3eefc',small?13:16);
  const traces=rows.map(({id})=>Array.from({length:duration},(_,j)=>log.sample(id,start+j)));
  const values=traces.flat().filter(Boolean).map(s=>s.v);
  const lo=Math.min(network.params.v_reset-2,...values)-1;
  const hi=Math.max(threshold+2,...values)+1;
  rows.forEach(({id,name},index)=>{
    const top=72+index*rowHeight;
    const shade=index?'#8ad5ff':'#d1afff';
    const x=j=>pad+span*j/(duration-1);
    const y=v=>top+29+(hi-v)*(rowHeight-44)/(hi-lo);
    label((index?'Post':'Pre')+'  ·  '+name,pad,top+14,shade,14,'left',span*.64);
    label(network.voltage[id].toFixed(1)+' mV',width-pad,top+14,muted,13,'right');
    ctx.fillStyle='#142338';
    ctx.fillRect(pad,top+23,span,rowHeight-32);
    ctx.setLineDash([4,5]);
    ctx.strokeStyle='#647791';
    ctx.beginPath();ctx.moveTo(pad,y(threshold));ctx.lineTo(width-pad,y(threshold));ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle=shade;ctx.lineWidth=1.7;ctx.beginPath();
    traces[index].forEach((s,j)=>{if(s)ctx.lineTo(x(j),y(s.v));});
    ctx.stroke();
    traces[index].forEach((s,j)=>{
      if(!s?.kind)return;
      ctx.fillStyle=s.kind===1?'#ffc16d':'#6debd9';
      ctx.beginPath();ctx.arc(x(j),y(s.v),3.6,0,Math.PI*2);ctx.fill();
    });
  });
  label('Last '+duration+' ms',pad,height-14,muted,12);
  label('Threshold '+threshold+' mV',width-pad,height-14,muted,12,'right');
}
