// Expression strength controls signal quality from full packet loss to clean video.
window.createVideoEffect = function createVideoEffect(v, canvas, readDensity) {
  const ctx=canvas.getContext('2d')
  const reader=document.createElement('canvas')
  const grab=reader.getContext('2d',{willReadFrequently:true})
  let request
  let signal=0,w,h,N,prev,next,history,result,seed=723,hold=0,burst=0,frame=0,last=-1,stamp=0,dirty=true
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  let soft,luma
  function init(){
   let s=Math.min(1,960/Math.max(v.videoWidth,v.videoHeight))
   w=reader.width=canvas.width=Math.max(1,Math.round(v.videoWidth*s))
   h=reader.height=canvas.height=Math.max(1,Math.round(v.videoHeight*s))
   N=w*h;soft=new Float32Array(N);luma=new Float32Array(N);prev=null;next=new Uint8Array(N);history=new Uint32Array(N);result=ctx.createImageData(w,h)
   frame=hold=burst=0;last=-1;dirty=true
  }
  function ramp(x){
   const t=Math.max(0,Math.min(1,x))
   return t*t*(3-2*t)
  }
  function intensity(x){return x*(.5+.5*ramp(x/.65))}
  function lineGain(loss){
   const u=Math.max(0,Math.min(1,(loss-.28)/.52))
   return u*u*(3-2*u)
  }
  function faintLines(image,loss){
   if(loss<=0||loss>=.66)return
   const strength=Math.min(1,loss/.28)*(1-ramp((loss-.36)/.30)),epoch=Math.floor(frame/3)
   const count=h*.009*strength
   for(let n=0;n<count;n++){
    let y=Math.floor(h*noise(n,11,epoch)),len=Math.ceil(w*(.025+.11*noise(n,7,epoch)))
    let x=Math.floor((w-len)*noise(n,5,epoch))
    let p=history[y*w+(x+Math.round(.09*w))%w]
    for(let j=0;j<len;j++)tint(image.data,y*w+x+j,p&255,p>>>8&255,p>>>16&255,.35*strength**.7*Math.min(1,count-n))
   }
  }
  function mosh(raw,loss,boost=0){
   const pixels=new Uint32Array(raw.buffer),out=new Uint32Array(result.data.buffer)
   for(let i=0;i<N;i++)next[i]=(raw[4*i]*3+raw[4*i+1]*6+raw[4*i+2])/10
   if(!prev){
    history.set(pixels);out.set(pixels);prev=next;next=new Uint8Array(N);next.set(prev)
   }
   const power=loss**1.45,lines=lineGain(loss)
   const flow=power+(1-lines)*(loss**.68-power)
   const coverage=flow+.22*boost+.13*(1-lines)*Math.min(1,loss*5)
   if(frame>0&&burst<=0){burst=5+Math.floor(rand()*10);if(rand()<loss*.76)hold=Math.floor((2+rand()*4)*power)}
   if(hold>0){hold--;return}
   burst--;frame++
   // Carry the previous image through a broken single-pixel sampling grid.
   function hash(x,y){
    let k=Math.imul(x,1597334677)^Math.imul(y,3812015801)
    k=Math.imul(k^(k>>>16),0x45d9f3b)
    return ((k^(k>>>16))>>>0)/4294967296
   }
   function field(x,y){
    let u=Math.floor(x),v=Math.floor(y),a=x-u,b=y-v
    return (hash(u,v)*(1-a)+hash(u+1,v)*a)*(1-b)+(hash(u,v+1)*(1-a)+hash(u+1,v+1)*a)*b
   }
   const t=frame*.095,mode=Math.floor(frame/4)%5
   out.set(pixels)
   for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
     let i=y*w+x,r=hash(x+frame*7,y),m=Math.abs(next[i]-prev[i])/255
     let f=field(x/54+t,y/36+t*.42)*.65+field(x/14,y/16-t)*.35
     if(f+.34*r+.22*m<1.04-.45*coverage)continue
     let dx=Math.round(w*.27*flow*(1+.42*boost)*(field(x/58+t,y/25)-.5))
     let dy=Math.round(h*.09*flow*(1+.18*boost)*(field(x/35,y/48-t)-.5))
     let src=((y+dy+h)%h)*w+(x+dx+w)%w
     out[i]=r<.76+.13*boost?history[src]:pixels[src]
    }
   }
   history.set(out)
   // Sample the damaged image rather than the clean frame.
   for(let k=0;k<N;k++){
    let p=out[k];next[k]=((p&255)*3+((p>>>8)&255)*6+((p>>>16)&255))/10
   }
   // Thin edge contours on a smoothed luminance field.
   for(let y=0;y<h;y++){
    let sum=0
    for(let x=-2;x<=2;x++)sum+=next[y*w+Math.max(0,Math.min(w-1,x))]
    for(let x=0;x<w;x++){
     let k=y*w+x;soft[k]=sum/5
     sum+=next[y*w+Math.min(w-1,x+3)]-next[y*w+Math.max(0,x-2)]
    }
   }
   for(let k=2*w;k<N-2*w;k++)luma[k]=(soft[k-2*w]+soft[k-w]+soft[k]+soft[k+w]+soft[k+2*w])*.2
   for(let k=3*w;k<N-3*w;k++){
    let gx=luma[k+1]-luma[k-1],gy=luma[k+w]-luma[k-w]
    soft[k]=Math.abs(gx)+Math.abs(gy)
   }
   for(let k=4*w;k<N-4*w;k++){
    if(soft[k]<38+55*(1-loss)||k%w<2||k%w>=w-2)continue
    let dir=Math.abs(luma[k+1]-luma[k-1])>Math.abs(luma[k+w]-luma[k-w])?1:w
    if(soft[k]<soft[k-dir]||soft[k]<=soft[k+dir])continue
    tint(result.data,k,luma[k]>175?24:255,luma[k]>175?24:255,luma[k]>175?24:255,.42*loss)
  
   }
   // Short horizontal tears in source colors.
   for(let n=0;n<Math.floor(h*.12*power);n++){
    let y=Math.floor(rand()*h),x=Math.floor(rand()*w),len=Math.ceil(w*(.025+rand()**2*.42))
    if(mode!==0)rand()
    const shortGain=lines+.30*lines*(1-lines)
    len=Math.ceil(len*shortGain*shortGain)
    for(let j=0;j<len&&x+j<w;j++){
     let k=y*w+x+j
     let sample=y*w+(x+Math.floor(j*.07))%w
     if(lines===1)out[k]=history[sample]
     else{
      let p=history[sample],a=shortGain**3
      tint(result.data,k,p&255,(p>>>8)&255,p>>>16&255,a)
     }
    }
   }
   // Extra source-colored lines use a separate seed to preserve the motion history.
   if(loss>.32){
    const u=(loss-.32)/.68
    const count=h*(.045*u+.108*u*u)*(1+.60*boost)
    for(let n=0;n<count;n++){
     const y=Math.floor(h*noise(n,211,frame))
     const length=Math.ceil(w*(.035+(.10+.24*u+.12*boost)*noise(n,212,frame)**2))
     const x=Math.floor((w-length)*noise(n,213,frame))
     const offset=Math.floor(w*(.04+.26*noise(n,214,frame)))
     const alpha=(.14+.81*u)*(.65+.35*noise(n,215,frame))*Math.min(1,count-n)
     for(let j=0;j<length;j++){
      const p=history[y*w+(x+offset+Math.floor(j*.07))%w]
      tint(result.data,y*w+x+j,p&255,p>>>8&255,p>>>16&255,alpha)
     }
    }
   }
   // Keep the original datamosh random sequence.
   if(mode>=2)for(let n=0;n<4*Math.ceil(6*power);n++)rand()
   let swap=prev;prev=next;next=swap
  }
  let sweepTime=0
  let fieldA,fieldB,traceSource,traceFrame
  const rgb=[0,4,255]
  // Directional Sobel edges from the damaged frame. No scan clock.
  let edgeCut=0
  const histogram=new Uint32Array(512)
  function trace(image,loss){
   if(loss<=0)return
   if(traceSource!==luma||traceFrame!==frame){
    if(traceSource!==luma){fieldA=new Float32Array(N);fieldB=new Int32Array(N)}
    traceSource=luma;traceFrame=frame
    for(let k=3*w;k<N-3*w;k++){
     let x=k%w
     if(x<2||x>=w-2)continue
     let a=luma[k+w+1]-luma[k-w-1],b=luma[k-w+1]-luma[k+w-1]
     let gx=a+b+2*(luma[k+1]-luma[k-1]),gy=a-b+2*(luma[k+w]-luma[k-w])
     fieldA[k]=Math.sqrt(gx*gx+gy*gy)*.25
     let ax=Math.abs(gx),ay=Math.abs(gy)
     fieldB[k]=ax>ay*2.414?1:ay>ax*2.414?w:gx*gy>0?w+1:w-1
    }
    histogram.fill(0)
    let count=0
    for(let k=4*w;k<N-4*w;k++){
     let g=fieldA[k],d=fieldB[k]
     if(g<16||g<=fieldA[k-d]||g<fieldA[k+d]||(luma[k]<86&&g<37))continue
     histogram[Math.min(511,Math.floor(g*2))]++;count++
    }
    let kept=0
    for(let b=511;b>=0;b--){
     kept+=histogram[b]
     if(kept>=count*.125){edgeCut=b/2;break}
    }
   }
   for(let k=4*w;k<N-4*w;k++){
    let g=fieldA[k],d=fieldB[k]
    if(g<16||g<=fieldA[k-d]||g<fieldA[k+d])continue
    let strength=Math.min(1,(g-16)/29)*loss
    let pale=luma[k]<86&&g<37
    if(pale)tint(image.data,k,255,255,255,.55*strength)
    else if(g>=edgeCut)tint(image.data,k,rgb[0],rgb[1],rgb[2],.84*strength)
   }
  }
  function noise(x,y,t){
   let v=Math.imul(x,1597334677)^Math.imul(y,3812015801)^Math.imul(t,196613)
   v=Math.imul(v^(v>>>16),0x45d9f3b)
   return ((v^(v>>>16))>>>0)/4294967296
  }
  function tint(buf,k,r,g,b,a){
   k*=4
   buf[k]+=(r-buf[k])*a;buf[k+1]+=(g-buf[k+1])*a;buf[k+2]+=(b-buf[k+2])*a
  }
  let scratch
  function scatter(image,loss,time){
   if(!loss)return
   const dst=new Uint32Array(image.data.buffer)
   if(!scratch||scratch.length!==N)scratch=new Uint32Array(N)
   scratch.set(dst)
   const strength=lineGain(loss)**3,f=frame
   for(let y=0;y<h;y++){
    let tear=noise(y,99,f)>1-.13*strength,slide=Math.floor(w*(noise(99,y,f)-.5))
    for(let x=0;x<w;x++){
     let c=noise(x,y,f),px=x+Math.floor(c*6+5*Math.sin(y*.15)),py=y+Math.floor(c*4+4*Math.sin(x*.17))
     let a=noise((px+3*f)>>5,(py+f)>>4,f>>2),b=noise(px>>3,py>>3,f>>1)
     if(!tear&&.52*a+.29*b+.19*c>.075*loss)continue
     let dx=tear?slide:Math.floor(w*(.62*(a-.5)+.46*(b-.5)+.03*(c-.5)))
     let drift=tear?Math.sin(time*(3+noise(y,23,f)*4)+y*43)*2.1*loss:0
     let sx=(x+Math.round((dx*.05+drift)*(tear?strength:lineGain(loss)))+w)%w
     dst[y*w+x]=scratch[y*w+sx]
    }
   }
  }
  let display,raw,decodeStamp=0
  function tick(now){
   request=requestAnimationFrame(tick)
   if(v.readyState<2)return
   if(!w)init()
   setSignal(readDensity())
   if(signal===1||(!dirty&&(v.paused||now-stamp<15)))return
   if(!v.paused&&stamp)sweepTime+=Math.min(.08,(now-stamp)/1000)
   stamp=now
   const loss=Math.min(1,(1-signal)/.9),amountFX=intensity(loss),boost=ramp(Math.max(0,(.1-signal)/.1)**1.25)
   // Advance source damage only on decoded frames. Keep the effect clock independent.
   if(dirty||!raw||(last!==v.currentTime&&now-decodeStamp>=31)){
    last=v.currentTime;decodeStamp=now;dirty=false
    grab.drawImage(v,0,0,w,h)
    raw=grab.getImageData(0,0,w,h).data
    mosh(raw,amountFX,boost)
   }
   if(!display||display.width!==w||display.height!==h)display=ctx.createImageData(w,h)
   const fx=result.data,mix=(1-amountFX)**2
   if(!mix)display.data.set(fx)
   else for(let i=0;i<fx.length;i+=4){
    const amount=mix
    for(let c=i;c<i+3;c++)display.data[c]=fx[c]+amount*(raw[c]-fx[c])
    display.data[i+3]=255
   }
   trace(display,amountFX)
   scatter(display,amountFX,sweepTime)
   faintLines(display,loss)
   ctx.putImageData(display,0,0)
  }
  function setSignal(value){
   let n=Number(value);if(!Number.isFinite(n))return
   n=Math.max(0,Math.min(1,n))
   if(n===signal)return
   if(n===1||Math.min(1,(1-signal)/.9)-Math.min(1,(1-n)/.9)>.2){prev=null;hold=burst=0}
   if(n>signal)hold=Math.min(hold,Math.floor(15*Math.min(1,(1-n)/.9)**1.45))
   dirty=true;hold=0;signal=n;canvas.hidden=n===1
  }
  v.addEventListener('loadedmetadata',init)
  request=requestAnimationFrame(tick)
  return ()=>{
    cancelAnimationFrame(request)
    v.removeEventListener('loadedmetadata',init)
    canvas.hidden=true
  }
}
