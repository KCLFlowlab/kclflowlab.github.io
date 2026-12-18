// Interaction QA for the live WakeLab tank: opening, solver progress, pointer/keyboard control, dart,
// fish and grid switching, layers, pause, off-screen stop and reduced motion.
const {chromium}=require('./browser/node_modules/playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const url=process.env.PREVIEW_URL||'http://127.0.0.1:8769/';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 const errors=[],checks=[];const note=m=>{checks.push(m);console.log('PASS: '+m);};
 fs.mkdirSync(path.join(root,'qa'),{recursive:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  const data=()=>page.locator('#flow-canvas').evaluate(c=>({...c.dataset}));
  const opacity=s=>page.locator(s).evaluate(e=>+getComputedStyle(e).opacity);
  await page.waitForFunction(()=>document.querySelector('#flow-canvas').dataset.renderer==='wakelab');
  assert.equal(await page.evaluate(()=>document.body.classList.contains('hero-ready')),false);
  assert.ok(await opacity('.site-header')<.2&&await opacity('.hero-tools')<.2&&await opacity('.hero-species')<.2,'No interface during the opening');
  await page.waitForFunction(()=>+document.querySelector('#flow-canvas').dataset.frame>10,null,{timeout:15000});
  assert.equal((await data()).mode,'intro');
  await page.waitForFunction(()=>document.body.classList.contains('hero-ready'),null,{timeout:8000});await page.waitForTimeout(1600);
  assert.ok(await opacity('.site-header')>.9&&await opacity('.hero-tools')>.9,'Interface appears after the opening');
  const d0=await data();assert.equal(d0.grid,'12');assert.equal(d0.species,'mackerel');
  note(`Opening shows only the live tank; the solver advances (frame ${d0.frame}, ${d0.solveMs} ms per frame at H12) and the interface fades in`);

  // Free swimming: without input the fish swims laps and turns round at each end, bending along its path.
  let yawMin=1e9,yawMax=-1e9,kMax=0;
  for(let i=0;i<24;i++){const d=await data();yawMin=Math.min(yawMin,+d.yaw);yawMax=Math.max(yawMax,+d.yaw);kMax=Math.max(kMax,Math.abs(+d.kappa));await page.waitForTimeout(500)}
  assert.ok(yawMax-yawMin>2.5&&kMax>1,`turns (yaw span ${(yawMax-yawMin).toFixed(2)} rad, max κ ${kMax})`);
  note(`Free swimming: the fish turns round (yaw span ${(yawMax-yawMin).toFixed(2)} rad) with a C-bend up to κ = ${kMax.toFixed(2)}/L`);
  // Pointer: the fish turns and swims towards the cursor.
  const y=async()=>+(await data()).y;
  for(let i=0;i<20;i++){await page.mouse.move(700+i,760-i);await page.waitForTimeout(60)}
  await page.waitForTimeout(3000);const low=await y();
  for(let i=0;i<20;i++){await page.mouse.move(700+i,250+i);await page.waitForTimeout(60)}
  await page.waitForTimeout(3000);const high=await y();
  assert.ok(low<-.2&&high>.2,`pointer guidance (y ${low} → ${high})`);
  note(`Pointer guidance: the fish turns and swims across (y = ${low.toFixed(2)} → ${high.toFixed(2)} L)`);
  // Keyboard, then a dart.
  await page.mouse.move(720,890);await page.locator('body').evaluate(()=>document.activeElement?.blur());
  const x0=+(await data()).x;await page.keyboard.down('ArrowLeft');await page.waitForTimeout(3500);await page.keyboard.up('ArrowLeft');
  const xl=+(await data()).x;assert.ok(xl<x0-.4,`ArrowLeft swims upstream (${x0} → ${xl})`);
  await page.keyboard.down('ArrowRight');await page.waitForTimeout(4000);await page.keyboard.up('ArrowRight');
  const x1=+(await data()).x;assert.ok(x1>xl+.4,`ArrowRight turns and swims downstream (${xl} → ${x1})`);
  assert.equal(await page.evaluate(()=>scrollY),0,'keys steer instead of scrolling');
  const f0=+(await data()).freq;await page.mouse.click(720,450);await page.waitForTimeout(500);const f1=+(await data()).freq;
  assert.ok(f1>f0+.2,`dart raises the tail-beat frequency (${f0} → ${f1})`);
  note(`Arrow keys: upstream, then turn round and downstream (x ${x0.toFixed(2)} → ${xl.toFixed(2)} → ${x1.toFixed(2)} L); a click darts (f* ${f0} → ${f1})`);
  // Live parameters.
  await page.locator('#param-toggle').click();await page.waitForSelector('#param-panel:not([hidden])');
  await page.locator('#param-panel input[data-param="re"]').fill('1000');await page.locator('#param-panel input[data-param="inflow"]').fill('0.5');await page.locator('#param-panel input[data-param="freq"]').fill('2');
  const pd=await data();assert.equal(pd.re,'20000');assert.equal(pd.inflow,'0.5');assert.equal(pd.freqSet,'2.0000');
  await page.waitForFunction(()=>+document.querySelector('#flow-canvas').dataset.freq>1.9,null,{timeout:8000});
  assert.match(await page.locator('#param-panel input[data-param="re"] + output').innerText(),/20,000/);
  await page.locator('#param-panel input[data-param="re"]').fill(String(Math.round(1000*Math.log(4)/Math.log(40))));await page.locator('#param-panel input[data-param="inflow"]').fill('0');await page.locator('#param-panel input[data-param="freq"]').fill('1.5625');
  await page.locator('#param-toggle').click();
  note('Parameter panel sets Re (log scale up to 20,000), f* and inflow live; the solver follows');
  await page.screenshot({path:path.join(root,'qa/wakelab-desktop.png')});

  // Fish, grid and layers.
  await page.locator('.fish-pick[data-fish="2"]').click();await page.waitForFunction(()=>document.querySelector('#flow-canvas').dataset.species==='tuna'&&+document.querySelector('#flow-canvas').dataset.frame>5,null,{timeout:15000});
  assert.equal(await page.locator('.fish-pick[data-fish="2"]').getAttribute('aria-pressed'),'true');
  await page.locator('#grid-toggle').click();await page.waitForFunction(()=>document.querySelector('#flow-canvas').dataset.grid==='16'&&+document.querySelector('#flow-canvas').dataset.frame>5,null,{timeout:20000});
  assert.equal(await page.locator('#grid-toggle').innerText(),'H16');
  await page.locator('.layer-toggle[data-layer="iso"]').click();await page.waitForFunction(()=>/iso/.test(document.querySelector('#flow-canvas').dataset.layers));
  await page.waitForTimeout(1500);await page.screenshot({path:path.join(root,'qa/wakelab-vortices.png')});
  await page.locator('.layer-toggle[data-layer="iso"]').click();
  note('Fish (tuna) and grid (H16) switches restart the tank; the vortex-surface layer toggles');

  // Pause stops the solver; direct input still runs it briefly.
  await page.locator('#motion-toggle').click();await page.waitForTimeout(800);let a=+(await data()).frame;await page.waitForTimeout(800);
  assert.equal(+(await data()).frame,a,'paused');
  await page.locator('body').evaluate(()=>document.activeElement?.blur());await page.keyboard.press('ArrowLeft');await page.waitForTimeout(600);
  assert.ok(+(await data()).frame>a,'input runs the solver while paused');
  await page.locator('#motion-toggle').click();
  await page.evaluate(()=>scrollTo(0,innerHeight*1.6));await page.waitForTimeout(900);a=+(await data()).frame;await page.waitForTimeout(800);
  assert.equal(+(await data()).frame,a,'no solving off-screen');
  note('Pause stops the solver (input still advances it briefly); scrolling the tank out of view stops it');

  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});mobile.on('pageerror',e=>errors.push(e.message));
  await mobile.goto(url);await mobile.waitForFunction(()=>document.querySelector('#flow-canvas').dataset.renderer==='wakelab');
  await mobile.waitForFunction(()=>document.body.classList.contains('hero-ready'));
  assert.equal((await mobile.locator('#flow-canvas').evaluate(c=>c.dataset.grid)),'8');
  await mobile.waitForTimeout(1500);const m0=+(await mobile.locator('#flow-canvas').evaluate(c=>c.dataset.frame));await mobile.waitForTimeout(1000);
  assert.equal(+(await mobile.locator('#flow-canvas').evaluate(c=>c.dataset.frame)),m0,'reduced motion: no autoplay');
  await mobile.locator('#flow-canvas').tap({position:{x:120,y:300}});await mobile.waitForTimeout(800);
  assert.ok(+(await mobile.locator('#flow-canvas').evaluate(c=>c.dataset.frame))>m0,'tap runs the tank');
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await mobile.screenshot({path:path.join(root,'qa/wakelab-mobile.png')});
  note('Phones start on H8; with reduced motion the tank waits and a tap runs it; no horizontal overflow');
  assert.deepEqual(errors,[]);
  const report={status:'passed',url,checks,errors};fs.writeFileSync(path.join(root,'qa/swimmer-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
