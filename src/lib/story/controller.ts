import type { createServiceScene } from './scene';

const introKey='ascelstack-table:service-intro:v1';
const starts=[0,.215,.399,.528,.682,.903];
const chapterStarts=[0,.468,.714];
const chapterFor=[0,0,1,1,2,2];
const clamp=(value:number)=>Math.min(1,Math.max(0,value));
export function initializeStory(story:HTMLElement){
  const pin=story.querySelector<HTMLElement>('.story-pin');
  const host=story.querySelector<HTMLElement>('[data-story-scene]');
  if(!pin||!host)return;
  const graphicsHost=host;
  const sticky=pin;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  const sections=Array.from(story.querySelectorAll<HTMLElement>('[data-story-copy]'));
  const tickets=Array.from(story.querySelectorAll<HTMLElement>('[data-story-ticket]'));
  const jumps=Array.from(story.querySelectorAll<HTMLButtonElement>('[data-story-jump]'));
  const controls=story.querySelector<HTMLElement>('[data-story-controls]');
  const bar=story.querySelector<HTMLElement>('[data-story-progress]');
  const intro=story.querySelector<HTMLElement>('[data-story-intro]');
  const sound=story.querySelector<HTMLButtonElement>('[data-story-sound]');
  const guestStatus=story.querySelector<HTMLElement>('[data-story-guest-status]');
  const guestEvent=story.querySelector<HTMLElement>('[data-story-guest-event]');
  const serviceStatus=story.querySelector<HTMLElement>('[data-story-service-status]');
  const serviceEvent=story.querySelector<HTMLElement>('[data-story-service-event]');
  let scene:Awaited<ReturnType<typeof createServiceScene>>|undefined;
  let soundOn=false,lastHandoff=-1,lastOrderStep=-1;
  let audio:AudioContext|undefined;
  let frame=0,target=0,progress=0,visible=true,lastMoment=-1,clock=0,previousTime=0,disposed=false,hasRendered=false;
  let observer:IntersectionObserver|undefined;
  let resize:ResizeObserver|undefined;
  let introTimer:ReturnType<typeof setTimeout>|undefined;
  let introStarted=0;

  story.dataset.enhanced='';
  if(controls)controls.hidden=false;
  if(bar)bar.hidden=false;
  if(sound&&'AudioContext' in window)sound.hidden=false;

  function showIntro(){
    if(reduced.matches||!intro)return;
    try{
      if(localStorage.getItem(introKey))return;
      localStorage.setItem(introKey,'1');
    }catch{
      try{
        if(sessionStorage.getItem(introKey))return;
        sessionStorage.setItem(introKey,'1');
      }catch{return}
    }
    intro.hidden=false;
    introStarted=performance.now();
    introTimer=setTimeout(hideIntro,1900);
  }
  function hideIntro(){
    clearTimeout(introTimer);
    if(intro)intro.hidden=true;
  }
  function finishIntro(){
    if(!intro||intro.hidden)return;
    clearTimeout(introTimer);
    introTimer=setTimeout(hideIntro,Math.max(0,470-(performance.now()-introStarted)));
  }
  function updateProgress(){
    const range=story.offsetHeight-sticky.offsetHeight;
    target=range>0?clamp(-story.getBoundingClientRect().top/range):0;
    if(!scene||visible)schedule();
  }
  function schedule(){
    if(!frame&&!disposed&&!document.hidden)frame=requestAnimationFrame(tick);
  }
  function chime(kind:number){
    if(!soundOn||audio?.state!=='running')return;
    const ctx=audio;
    const now=ctx.currentTime;
    for(const [i,hz] of (kind===2?[658,880]:[523,784]).entries()){
      const tone=ctx.createOscillator(),gain=ctx.createGain();
      const start=now+i*.11;
      tone.type='sine';
      tone.frequency.setValueAtTime(hz,start);
      gain.gain.setValueAtTime(.0001,start);
      gain.gain.exponentialRampToValueAtTime(.075,start+.02);
      gain.gain.exponentialRampToValueAtTime(.001,start+.28);
      tone.connect(gain).connect(ctx.destination);
      tone.start(start);tone.stop(start+.31);
    }
  }
  function updateCopy(moment:number){
    if(moment===lastMoment)return;
    for(const [index,node] of sections.entries())node.hidden=index!==moment;
    for(const [index,node] of tickets.entries())node.hidden=index!==moment;
    for(const [index,node] of jumps.entries()){
      if(index===chapterFor[moment])node.setAttribute('aria-current','step');
      else node.removeAttribute('aria-current');
    }
    if((moment===2||moment===4)&&lastMoment>=0&&moment>lastMoment)chime(moment);
    lastMoment=moment;
  }
  function tick(ms:number){
    frame=0;
    const step=Math.min(.045,Math.max(.001,(ms-(previousTime||ms-16))/1000));
    previousTime=ms;
    const skipEasing=reduced.matches||!visible||!scene||!hasRendered;
    progress=skipEasing?target:progress+(target-progress)*Math.min(1,step*10);
    hasRendered=true;
    if(Math.abs(target-progress)<.0001)progress=target;
    if(!reduced.matches)clock+=step;
    const moment=starts.findLastIndex(start=>progress>=start);
    updateCopy(moment);
    if(moment===1){
      const orderStep=progress>=.390?3:progress>=.335?2:progress>=.299?1:0;
      if(orderStep!==lastOrderStep){
        lastOrderStep=orderStep;
        const [status,event]=[
          ['Scan the table QR','Table identified'],
          ['Menu open','Dish selected'],
          ['Reviewing order','Ready to confirm'],
          ['Order placed','Sent from the table'],
        ][orderStep];
        if(guestStatus)guestStatus.textContent=status;
        if(guestEvent)guestEvent.textContent=event;
      }
    }
    if(moment===4){
      const handoff=progress>=.889?3:progress>=.754?2:progress>=.708?1:0;
      if(handoff!==lastHandoff){
        lastHandoff=handoff;
        const [status,event]=[
          ['Ready to serve','Waiter notified'],
          ['At the chef’s counter','Picking up the dish'],
          ['On the way to Table 07','Dish collected'],
          ['Served at Table 07','Delivery confirmed'],
        ][handoff];
        if(serviceStatus)serviceStatus.textContent=status;
        if(serviceEvent)serviceEvent.textContent=event;
      }
    }
    bar?.style.setProperty('--story-progress',String(progress));
    if(scene&&visible){
      const poses=[0,.345,.472,.589,.823,.988];
      try{scene.render(reduced.matches?poses[moment]:progress,reduced.matches?0:clock,moment)}
      catch{
        scene?.dispose();scene=undefined;
        delete story.dataset.webgl;
      }
    }
    if(visible&&scene&&!reduced.matches)schedule();
  }
  for(const [index,button] of jumps.entries()){
    button.addEventListener('click',()=>{
      const range=story.offsetHeight-sticky.offsetHeight;
      window.scrollTo({top:window.scrollY+story.getBoundingClientRect().top+range*chapterStarts[index],behavior:reduced.matches?'instant':'smooth'});
    });
  }
  sound?.addEventListener('click',async()=>{
    if(!soundOn){
      try{
        audio??=new AudioContext();
        await audio.resume();
        soundOn=true;
      }catch{return}
    }else soundOn=false;
    sound.setAttribute('aria-pressed',String(soundOn));
    const on=sound.querySelector<HTMLElement>('[data-sound-on]');
    const off=sound.querySelector<HTMLElement>('[data-sound-muted]');
    const label=sound.querySelector<HTMLElement>('[data-sound-label]');
    if(on)on.hidden=!soundOn;
    if(off)off.hidden=soundOn;
    if(label)label.textContent=soundOn?'Sound on':'Sound off';
  });

  addEventListener('scroll',updateProgress,{passive:true});
  addEventListener('resize',updateProgress,{passive:true});
  document.addEventListener('visibilitychange',schedule);
  reduced.addEventListener('change',schedule);
  observer=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible){previousTime=0;updateProgress();schedule()}
  });
  observer.observe(sticky);
  resize=new ResizeObserver(updateProgress);
  resize.observe(sticky);
  addEventListener('pagehide',event=>{
    if(event.persisted)return;
    disposed=true;cancelAnimationFrame(frame);clearTimeout(introTimer);
    observer?.disconnect();resize?.disconnect();scene?.dispose();
    void audio?.close();
    removeEventListener('scroll',updateProgress);
    removeEventListener('resize',updateProgress);
    document.removeEventListener('visibilitychange',schedule);
    reduced.removeEventListener('change',schedule);
  },{once:true});
  updateProgress();
  const viewport=story.getBoundingClientRect();
  if(viewport.top<=window.innerHeight&&viewport.bottom>0&&target<.01)showIntro();
  void import('./scene').then(async module=>{
    if(disposed)return;
    const next=await module.createServiceScene(graphicsHost);
    if(disposed){next.dispose();return}
    scene=next;
    story.dataset.webgl='';
    schedule();
  }).catch(()=>{}).finally(finishIntro);
}
