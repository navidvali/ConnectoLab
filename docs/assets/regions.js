// Activity is grouped by dominant neuropil, never by the nearest mesh vertex.
const FlyRegions=(()=>{
  const terms={
    AL:['Antennal lobe','Olfactory sensory cells send input here. Projection neurons carry odour information to the lateral horn and mushroom body.'],
    AME:['Accessory medulla','A small region beside the medulla. Inspect its small assigned population carefully when comparing rates.'],
    AMMC:['Antennal mechanosensory and motor centre','Receives signals from antennal movement. Wind and vibration can recruit different mechanosensory populations.'],
    AOTU:['Anterior optic tubercle','Part of a visual route toward the central complex, which supports orientation.'],
    ATL:['Antler','A narrow region connecting the inferior bridge with the superior lateral protocerebrum.'],
    AVLP:['Anterior ventrolateral protocerebrum','A higher sensory region that includes circuits responsive to antennal vibration.'],
    BU:['Bulb','A relay for sensory information reaching ring neurons of the ellipsoid body.'],
    CAN:['Cantle','A small compartment near the midline. Very few model cells have their largest synapse count here.'],
    CRE:['Crepine','A central region near the mushroom body lobes. Its cells can participate in several pathways.'],
    EB:['Ellipsoid body','Part of the central complex. Populations here help represent the direction the fly faces.'],
    EPA:['Epaulette','A small region below the inferior clamp. A handful of cells can dominate its normalized score.'],
    FB:['Fan-shaped body','A layered part of the central complex involved in navigation and action selection.'],
    FLA:['Flange','A ventromedial compartment close to the oesophagus. Compare it with neighbouring regions across the three cues.'],
    GA:['Gall','A small region associated with central-complex pathways. Rates here reflect only a few assigned cells.'],
    GNG:['Gnathal ganglion','Contains circuits associated with taste, feeding and movements of the mouthparts. The arena does not simulate eating.'],
    GOR:['Gorget','A ventromedial compartment close to the midline. Activity can come from cells spanning multiple regions.'],
    IB:['Inferior bridge','A narrow region linking the two sides of the inferior protocerebrum.'],
    ICL:['Inferior clamp','Part of the inferior protocerebrum near the stalk of the mushroom body.'],
    IPS:['Inferior posterior slope','A posterior region containing pathways between central processing areas and descending circuits.'],
    LAL:['Lateral accessory lobe','Receives central-complex output relevant to steering. The virtual fly uses a separate programmed controller.'],
    LA:['Lamina','An early visual relay. Many photoreceptors send signals here before information reaches deeper optic layers.'],
    LH:['Lateral horn','Receives processed odour information from the antennal lobe and contributes to innate odour responses.'],
    LOP:['Lobula plate','Contains circuits selective for the direction of visual motion. A light flash provides no moving pattern.'],
    LO:['Lobula','A visual processing centre with pathways that carry visual features toward the central brain.'],
    MB_CA:['Mushroom body calyx','A major input zone for Kenyon cells. It receives odour information from antennal-lobe projection neurons.'],
    MB_ML:['Mushroom body medial lobe','Kenyon cell axons meet output and modulatory neurons here. This model has fixed weights and does not learn.'],
    MB_PED:['Mushroom body pedunculus','A stalk carrying Kenyon cell axons from the calyx toward the lobes.'],
    MB_VL:['Mushroom body vertical lobe','Part of an associative learning circuit. Activity alone cannot show that a memory formed.'],
    ME:['Medulla','A layered visual centre that receives signals from the lamina and photoreceptors. Compare input spikes with local threshold crossings.'],
    NO:['Noduli','Paired central-complex structures associated with information about self-motion.'],
    OCG:['Ocellar ganglion','Associated with the simple eyes on top of the head. The light stimulus uses a sampled photoreceptor population.'],
    PB:['Protocerebral bridge','A central-complex region whose neural populations participate in heading and navigation.'],
    PLP:['Posterior lateral protocerebrum','A lateral compartment of the central brain. The response depends on which connected cells reached threshold.'],
    PRW:['Prow','A compartment near the front of the suboesophageal zone, close to feeding-related pathways.'],
    PVLP:['Posterior ventrolateral protocerebrum','Receives visual projections from the optic lobe. Its response can depend on stimulus features beyond brightness.'],
    SAD:['Saddle','A region of the suboesophageal zone. This dataset assigns many wind-sensitive input cells here.'],
    SCL:['Superior clamp','A compartment of the inferior protocerebrum above the mushroom body stalk.'],
    SIP:['Superior intermediate protocerebrum','A higher brain compartment between the superior medial and lateral regions.'],
    SLP:['Superior lateral protocerebrum','A lateral compartment of the superior brain containing several higher-order pathways.'],
    SMP:['Superior medial protocerebrum','A higher brain region near the midline. Inspect the cell types carrying its activity.'],
    SPS:['Superior posterior slope','A posterior compartment with connections to descending pathways. A spike here does not imply a specific movement.'],
    VES:['Vest','A ventromedial compartment near the oesophagus. Compare left and right responses using the same stimulus.'],
    WED:['Wedge','A mechanosensory region that receives information about antennal vibrations.']
  };
  function describe(name){
    const base=name.replace(/_[LR]$/,'');
    const [label,role]=terms[base]||['Unassigned','This cell has no named home region.'];
    const side=name.endsWith('_L')?'Left':name.endsWith('_R')?'Right':'';
    return {name,label,role,side,title:label+(side?' · '+side:'')};
  }
  const traceLength=96, history=160;
  class Log{
    constructor(net,home,names){
      this.net=net;this.home=home;this.names=names;this.stride=names.length*2;
      this.series=new Uint32Array(this.stride*history);
      this.first=new Int32Array(this.stride);
      this.members=names.map(()=>[]);
      for(let i=0;i<home.length;i++)this.members[home[i]].push(i);
      this.recent=new Int32Array(this.stride);
      this.examples=new Int32Array(this.stride);
      net.sampleWindow=traceLength;
      net.samples=new Int16Array(traceLength*net.n);
      this.reset();
    }
    reset(){
      this.series.fill(0);this.since=-1;this.event=-1;this.first.fill(-1);this.examples.fill(-1);
    }
    mark(tick,cue){
      this.since=tick;this.event=cue;this.first.fill(-1);
    }
    take(){
      const net=this.net, t=net.tick-1, slot=t%net.delay, offset=(t%history)*this.stride;
      this.series.fill(0,offset,offset+this.stride);
      const queue=net.pending[slot];
      for(let j=0;j<net.pendingCounts[slot];j++){
        const i=queue[j], k=this.home[i]*2+net.lastKind[i]-1;
        this.series[offset+k]++; this.examples[k]=i;
        if(this.since>=0&&this.first[k]<0)this.first[k]=t-this.since;
      }
    }
    sum(width){
      this.recent.fill(0);
      for(let t=Math.max(0,this.net.tick-width);t<this.net.tick;t++){
        const offset=t%history*this.stride;
        for(let j=0;j<this.stride;j++)this.recent[j]+=this.series[offset+j];
      }
      return this.recent;
    }
    example(id,filter){
      let winner=-1;
      for(let k=0;k<2;k++){
        if(filter&&k+1!==filter)continue;
        const i=this.examples[id*2+k];
        if(i>=0&&(winner<0||this.net.lastSpike[i]>this.net.lastSpike[winner]))winner=i;
      }
      return winner;
    }
    sample(i,t){
      if(t<Math.max(0,this.net.tick-traceLength)||t>=this.net.tick)return null;
      const v=this.net.samples[(t%traceLength)*this.net.n+i];
      return {v:(v>>2)/10, kind:v&3};
    }
  }
  return {describe,Log,traceLength};
})();
