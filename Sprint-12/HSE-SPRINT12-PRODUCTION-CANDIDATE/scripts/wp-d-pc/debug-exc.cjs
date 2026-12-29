const { connect } = require('./cdp.cjs');
(async () => {
  const c = await connect();
  await new Promise((r) => setTimeout(r, 500));
  const handle = await c.evaljs(() => {
    const h = document.querySelector('[name=captcha-action]');
    const wrap = h.parentElement;
    const rr = h.getBoundingClientRect(); const wr = wrap.getBoundingClientRect();
    const sx = rr.x + rr.width/2, y = rr.y + rr.height/2, ex = wr.x + wr.width - rr.width - 3;
    const fire = (el,t,x)=>el.dispatchEvent(new MouseEvent(t,{bubbles:true,cancelable:true,view:window,clientX:x,pageX:x,clientY:y,pageY:y,button:0,buttons:t==='mouseup'?0:1}));
    fire(h,'mousedown',sx);
    for(let i=1;i<=20;i++) fire(wrap,'mousemove',sx+((ex-sx)*i)/20);
    fire(wrap,'mouseup',ex);
    return h.style.left;
  });
  await new Promise((r)=>setTimeout(r,400));
  console.log('LEFT', handle);
  console.log('EXC', JSON.stringify(c.exceptions.map(e=>e.exception&&e.exception.description), null, 2));
  process.exit(0);
})().catch((e)=>{console.error(e);process.exit(1);});
