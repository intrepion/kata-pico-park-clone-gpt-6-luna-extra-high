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
  const browser = await chromium.launch();
  async function scenario(test,{saved, blocked, random=0}={}){
    const page=await browser.newPage();
    try{
       page.setDefaultTimeout(5500);await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
      const errors=[]; page.on('pageerror',error=>errors.push(error.message));
      await page.clock.install({time});
      await page.addInitScript(({random})=>{
        Math.random=()=>random;
      },{random});
      await page.goto(url);
      await test(page);
      assert.deepEqual(errors,[]);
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
    console.log(JSON.stringify(map.getCoverageSummary().toJSON(),null,2));
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
