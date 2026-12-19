// Expression strength controls signal quality from full packet loss to clean video.
window.createVideoEffect = function createVideoEffect(v, canvas, readDensity) {
  const ctx=canvas.getContext('2d')
  const reader=document.createElement('canvas')
  const grab=reader.getContext('2d',{willReadFrequently:true})
  let request
  let signal=0,w,h,N,prev,next,history,result,seed=723,hold=0,burst=0,frame=0,last=-1,stamp=0,dirty=true
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  function init(){
   let s=Math.min(1,960/Math.max(v.videoWidth,v.videoHeight))
   w=reader.width=canvas.width=Math.max(1,Math.round(v.videoWidth*s))
   h=reader.height=canvas.height=Math.max(1,Math.round(v.videoHeight*s))
   N=w*h;prev=null;next=new Uint8Array(N);history=new Uint32Array(N);result=ctx.createImageData(w,h)
   frame=hold=burst=0;last=-1;dirty=true
  }
  function mosh(raw,loss){
   const pixels=new Uint32Array(raw.buffer),out=new Uint32Array(result.data.buffer)
   for(let i=0;i<N;i++)next[i]=(raw[4*i]*3+raw[4*i+1]*6+raw[4*i+2])/10
   if(!prev){
    history.set(pixels);out.set(pixels);prev=next;next=new Uint8Array(N);next.set(prev)
   }
   const power=loss**1.45
   if(frame>0&&burst<=0){burst=5+Math.floor(rand()*10);if(rand()<loss*.97)hold=Math.floor((3+rand()*12)*power)}
   if(hold>0){hold--;return}
   burst--;frame++
   // Estimate backward motion between decoded frames, then reuse the damaged reference.
   for(let y=0;y<h;y+=8){
   let lost=0,extra=0,channel=0
   for(let x=0;x<w;x+=8){
    let bw=Math.min(8,w-x),bh=Math.min(8,h-y),base=y*w+x
    if(lost<=0&&rand()<.085*power){lost=2+Math.floor(rand()*10);extra=8*Math.round((rand()-.5)*12);channel=rand()<1?1:0}
    const bad=lost-- > 0
    let dx=0,dy=0,best=1e9
    function test(u,v){
     if(x+u<0||x+u+bw>w||y+v<0||y+v+bh>h)return
     let delta=u+v*w,cost=(Math.abs(u)+Math.abs(v))*2
     for(let j=1;j<bh;j+=2)for(let i=1;i<bw;i+=2){
      let k=base+j*w+i;cost+=Math.abs(next[k]-prev[k+delta])
     }
     if(cost<best){best=cost;dx=u;dy=v}
    }
    test(0,0)
    if(best>42)for(let step of [8,4,2,1]){
     let a=dx,b=dy
     test(a+step,b);test(a-step,b);test(a,b+step);test(a,b-step)
    }
    let keep=bad||rand()<power*.948
    let mx=Math.min(w-x-bw,Math.max(-x,Math.round(dx*(1+loss*.65))+(bad?extra:0)))
    let my=Math.min(h-y-bh,Math.max(-y,Math.round(dy*(1+loss*.65))))
    let off=my*w+mx
    for(let j=0;j<bh;j++){
     let k=base+j*w
     if(!keep){out.set(pixels.subarray(k,k+bw),k);continue}
     for(let i=k;i<k+bw;i++){
      let p=history[i+off]
      out[i]=p
     }
    }
   }}
   history.set(out)
   // Tear narrow strips from the same damaged frame without accumulating them.
   let state=frame*731+123
   function jitter(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
   // Cover every scan row at full loss. Use short offsets to retain block structure.
   for(let y=0;y<h;){
    let rows=jitter()<.78?1:2
    let amount=jitter()<.26?w*.26:Math.min(1.4,w*.02)
    let dx=Math.round((1+jitter()*amount)*power)*(jitter()<.5?-1:1)
    let split=(w+dx)%w
    for(let end=Math.min(h,y+rows);y<end;y++){
     let k=y*w
     out.set(history.subarray(k+split,k+w),k)
     out.set(history.subarray(k,k+split),k+w-split)
    }
   }
   for(let group=0;group<Math.round(h*.116*power);group++){
    let y0=Math.floor(jitter()*h),anchor=Math.floor(w*jitter()/8)*8
    let direction=jitter()<.5?-1:1,span=w*(.12+.6*jitter()),count=3+Math.floor(jitter()*7)
    let source=jitter()<.25?pixels:history
    for(let n=0;n<count;n++){
     let y=y0+Math.floor(jitter()*22),len=Math.floor(span*(.3+.7*jitter()))
     if(y>=h)continue
     let x0=anchor+Math.floor((jitter()-.5)*w*.15)-(direction<0?len:0)
     let dx=direction*Math.round(w*(.03+jitter()*.25)*loss)
     let stretch=jitter()<.45?0.035:1
     let height=jitter()<.8?1:2
     for(let j=y;j<Math.min(h,y+height);j++){
      for(let x=Math.max(0,x0);x<Math.min(w,x0+len);x++){
       let sx=anchor+Math.floor((x-anchor)*stretch)-dx
       out[j*w+x]=source[j*w+((sx%w+w)%w)]
      }
     }
    }
   }
   // White accents are drawn after feedback so they never accumulate.
   let budget=Math.round(N*.02*power)
   let dots=Math.floor(budget*(.14+.52*jitter()))
   for(let tries=0;budget>0&&tries<2*N&&tries<Math.ceil(.08*N)+64;tries++){
    const dot=budget<=dots
    const length=dot?Math.min(2,w):Math.min(w,budget,Math.max(3,Math.floor(w*(.015+.25*jitter()**2))))
    const x=Math.floor(jitter()*(w-length+1)), y=Math.floor(jitter()*h)
    for(let row=y;row<Math.min(h,y+(dot?2:1));row++){
     for(let k=row*w+x;k<row*w+x+length&&budget>0;k++){
      if(out[k]===0xffffffff)continue
      out[k]=0xffffffff;budget--
     }
    }
   }
   let swap=prev;prev=next;next=swap
  }
  function tick(now){
   request=requestAnimationFrame(tick)
   if(v.readyState<2)return
   if(!w)init()
   const n=Math.min(1,Math.max(0,Number(readDensity())||0))
   if(n!==signal){
    if(n===1||n-signal>.2){prev=null;hold=burst=0}
    if(n>signal)hold=Math.min(hold,Math.floor(15*(1-n)**1.45))
    signal=n
    canvas.hidden=n===1
    dirty=true
   }
   if(signal===1||(!dirty&&(v.paused||last===v.currentTime||now-stamp<32)))return
   stamp=now;last=v.currentTime;dirty=false
   grab.drawImage(v,0,0,w,h);const raw=grab.getImageData(0,0,w,h).data;mosh(raw,1-signal);if(signal===0)ctx.putImageData(result,0,0)
   else{
    const display=ctx.createImageData(w,h),src=raw,fx=result.data,mix=signal*signal
    for(let i=0;i<fx.length;i+=4){
     let amount=fx[i]===255&&fx[i+1]===255&&fx[i+2]===255?0:mix
     for(let c=i;c<i+3;c++)display.data[c]=fx[c]+amount*(src[c]-fx[c])
     display.data[i+3]=255
    }
    ctx.putImageData(display,0,0)
   }
  }
  v.addEventListener('loadedmetadata',init)
  request=requestAnimationFrame(tick)
  return ()=>{
    cancelAnimationFrame(request)
    v.removeEventListener('loadedmetadata',init)
    canvas.hidden=true
  }
}
