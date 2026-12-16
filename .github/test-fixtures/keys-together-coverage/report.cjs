const assert = require('node:assert/strict');
const fs = require('node:fs');
process.chdir(require('node:path').resolve(__dirname,'../../..'));
const {createServer} = require('node:http');
const {chromium} = require('playwright');
const {createInstrumenter} = require('istanbul-lib-instrument');
const {createCoverageMap} = require('istanbul-lib-coverage');
const ts = require('typescript');

const instrumenter = createInstrumenter({parserPlugins:['typescript'], compact:false});
const original = fs.readFileSync('game.ts','utf8');
const bundle = ts.transpileModule(instrumenter.instrumentSync(original,'game.ts').replace(/\}\)\(\);\s*$/, 'Object.assign(window,{coverageState:state});})();'), {
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}
}).outputText;
const map = createCoverageMap({'game.ts':instrumenter.lastFileCoverage()});
const assets = {
  '/': ['text/html', fs.readFileSync('index.html')],
  '/game.js': ['text/javascript',bundle],
  '/style.css': ['text/css',fs.readFileSync('style.css')],
};
const server = createServer((req,res)=>{
  const asset = assets[req.url];
  if (!asset){ res.writeHead(404).end(); return; }
  res.writeHead(200,{'content-type':asset[0]}).end(asset[1]);
});
const time = new Date('2026-01-01T12:00:00Z');
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port+'/';
  const browser = await chromium.launch({chromiumSandbox:process.env.COVERAGE_LOCAL_SANDBOX==="1"});
  async function scenario(test,{random=0,startupIssue=null,expectedErrors=[],pixelRatio}={}){
    const page=await browser.newPage();
    try{
       page.setDefaultTimeout(5500);await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
      const errors=[]; page.on('pageerror',error=>errors.push(error.message));
      await page.clock.install({time});
      await page.addInitScript(({random,startupIssue,pixelRatio})=>{
        Math.random=()=>random;
        if(startupIssue==='context') HTMLCanvasElement.prototype.getContext=()=>null;
        if(pixelRatio!==undefined) Object.defineProperty(window,'devicePixelRatio',{value:pixelRatio,configurable:true});
      },{random,startupIssue,pixelRatio});
      if(startupIssue==='canvas') await page.route(url, route=>route.fulfill({
        contentType:'text/html',
        body:assets['/'][1].toString().replace('id="game"','id="missing-game"'),
      }));
      const ready=page.goto(url);
      if(expectedErrors.length) await Promise.all([ready,page.waitForEvent('pageerror')]);
      else await ready;
      await test(page);
      assert.deepEqual(errors,expectedErrors);
      map.merge(await page.evaluate(()=>globalThis.__coverage__));
    }finally{await page.close();}
  }
  try{
    await scenario(async page=>{
      const until=async (selector,re)=>{
        await page.waitForFunction(([css,source])=>new RegExp(source).test(document.querySelector(css).textContent),[selector,re.source]);
      };
      await page.locator('[data-players="4"]').click();
      assert.equal(await page.locator('[data-players="4"]').getAttribute('aria-pressed'),'true');
      await page.locator('#start-button').click();
      assert.equal(await page.evaluate(()=>window.coverageState.players.length),4);
      const x=await page.evaluate(()=>window.coverageState.players[0].x);
      await page.keyboard.down('d');
      await page.clock.runFor(180);
      await page.keyboard.up('d');
      assert.ok(await page.evaluate(()=>window.coverageState.players[0].x)>x);
      await page.keyboard.press('w');
      await page.clock.runFor(60);
      assert.equal(await page.evaluate(()=>window.coverageState.players[0].grounded),false);
      await page.evaluate(()=>{window.coverageState.players[0].y=800;});
      await page.clock.runFor(40);
      assert.ok(await page.evaluate(()=>window.coverageState.players[0].y)<480);
      await page.keyboard.down('a');
      await page.clock.runFor(90);
      await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      await page.keyboard.up('a');
      await page.keyboard.press('r');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#menu-card').isVisible(),true);
      await page.locator('[data-players="2"]').click();
      await page.locator('#start-button').click();
      for(let room=0;room<3;room++){
        if(room){
          assert.equal(await page.evaluate(()=>window.coverageState.level.gate.open),false);
          await page.evaluate(()=>{
            const s=window.coverageState,g=s.level.gate;
            Object.assign(s.players[0],{x:g.x-s.players[0].w-2,y:480-s.players[0].h});
          });
          await page.keyboard.down('d');
          await page.clock.runFor(80);
          await page.keyboard.up('d');
          assert.ok(await page.evaluate(()=>window.coverageState.players[0].x + window.coverageState.players[0].w <= window.coverageState.level.gate.x+2));
          await page.evaluate(()=>{
            const s=window.coverageState;
            for(const [index,pad] of s.level.switches.entries())s.players[index].x=pad.x+4;
          });
          await page.clock.runFor(60);
          assert.equal(await page.evaluate(()=>window.coverageState.level.gate.open),true);
        }
        await page.evaluate(()=>{
          const s=window.coverageState;
          Object.assign(s.players[0],{x:s.level.key.x,y:s.level.key.y,vx:0,vy:0});
        });
        await page.clock.runFor(35);
        await until('#status-text',/Key found/);
        assert.equal(await page.locator('#result-card').isVisible(),false);
        await page.evaluate(()=>{
          const s=window.coverageState;
          for(const player of s.players)Object.assign(player,{x:s.level.exit.x+20,y:s.level.platforms[0].y-player.h,vx:0,vy:0});
        });
        await page.clock.runFor(70);
        await until('#result-eyebrow',room===2?/WHOLE ADVENTURE/:/CLEAR/);
        await page.locator('#result-button').click();
      }
      assert.equal(await page.evaluate(()=>window.coverageState.levelIndex),0);
      await page.locator('#restart-button').click();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#menu-card').isVisible(),true);
    });
    await scenario(async page=>{
      await page.locator('#restart-button').click();
      assert.equal(await page.locator('#menu-card').isVisible(),true);
      await page.locator('[data-players="3"]').click();
      await page.locator('#start-button').click();
      assert.equal(await page.evaluate(()=>window.coverageState.players.length),3);
      await page.evaluate(()=>{
        const s=window.coverageState;
        s.players[0].x=s.level.key.x;
        s.players[0].y=s.level.key.y;
      });
      await page.waitForFunction(()=>window.coverageState.collected);
      await page.evaluate(()=>{
        const s=window.coverageState;
        s.players.forEach(p=>Object.assign(p,{x:s.level.exit.x+20,y:480-p.h,vx:0,vy:0}));
      });
      await page.waitForFunction(()=>window.coverageState.mode==='won');
      await page.locator('#restart-button').click();
      assert.equal(await page.evaluate(()=>window.coverageState.mode),'playing');
      assert.equal(await page.evaluate(()=>window.coverageState.collected),false);
      await page.evaluate(()=>{
        const s=window.coverageState;
        Object.assign(s.players[0],{x:s.level.key.x,y:s.level.key.y,vx:0,vy:0});
      });
      await page.waitForFunction(()=>window.coverageState.collected);
      await page.evaluate(()=>{
        const s=window.coverageState;
        s.players.forEach(p=>Object.assign(p,{x:s.level.exit.x+20,y:480-p.h,vx:0,vy:0}));
      });
      await page.locator('#result-button').click();
      assert.equal(await page.evaluate(()=>window.coverageState.levelIndex),1);
      await page.evaluate(()=>{
        const s=window.coverageState,g=s.level.gate;
        Object.assign(s.players[0],{x:g.x+g.w+1,y:480-s.players[0].h,vx:0,vy:0});
      });
      await page.keyboard.down('a');
      await page.clock.runFor(66);
      await page.keyboard.up('a');
      assert.equal(await page.evaluate(()=>window.coverageState.players[0].x),705);
      await page.evaluate(()=>{
        const s=window.coverageState,g=s.level.gate,p=s.players[0];
        Object.assign(p,{x:g.x+1,y:g.y-p.h-4,vx:0,vy:3});
      });
      await page.clock.runFor(150);
      assert.equal(await page.evaluate(()=>window.coverageState.players[0].y+window.coverageState.players[0].h),250);
      assert.equal(await page.evaluate(()=>window.coverageState.level.gate.open),false);
      const refused=await page.evaluate(()=>{
        const event=new KeyboardEvent('keydown',{code:'ArrowUp',cancelable:true,repeat:true});
        window.dispatchEvent(event);
        return {canceled:event.defaultPrevented,grounded:window.coverageState.players[0].grounded};
      });
      assert.deepEqual(refused,{canceled:true,grounded:true});
      await page.keyboard.press('Escape');
      const allowed=await page.evaluate(()=>{
        const event=new KeyboardEvent('keydown',{code:'ArrowLeft',cancelable:true});
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
      assert.equal(allowed,false);
      const scale=await page.locator('#game').evaluate(canvas=>({
        width:canvas.width,css:Math.round(canvas.getBoundingClientRect().width),
      }));
      assert.equal(scale.width,scale.css);
    },{pixelRatio:0});
    for(const [startupIssue,message] of [['canvas','Unexpected element #game'],['context','Canvas 2D is unavailable']]){
      await scenario(async page=>{
        assert.equal(await page.evaluate(()=>typeof window.coverageState),'undefined');
      },{startupIssue,expectedErrors:[message]});
    }
    if(process.env.COVERAGE_OUTPUT) fs.writeFileSync(process.env.COVERAGE_OUTPUT,JSON.stringify(map.toJSON()));
    console.log(JSON.stringify(map.getCoverageSummary().toJSON(),null,2));
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
