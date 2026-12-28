/**
 * Records the screen while the panel opens and closes and while filters leave few posts, and logs each change of the loader.
 *   node .claude/skills/test-android/loader.mjs <folder> panel,strict,loosen,none,rapid,scrolled
 * All six take about 80 seconds. It puts your settings back. OVER-POSTS in the log means the sky covered a post, which is a bug.
 */
import {execFileSync,spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
const out=process.argv[2]||'test-results/loader', cases=(process.argv[3]||'panel,strict,loosen,none,rapid,scrolled').split(',').filter(Boolean);
mkdirSync(out,{recursive:true});
const ADB=(process.env.ANDROID_HOME||process.env.HOME+'/Library/Android/sdk')+'/platform-tools/adb';
const adb=(...a)=>execFileSync(ADB,a,{encoding:'utf8'});const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const APP='app.socialcockpit';
adb('shell','am','start','-n',APP+'/.MainActivity');await sleep(1500);
const pid=adb('shell','pidof',APP).trim();adb('forward','tcp:9333','localabstract:webview_devtools_remote_'+pid);
async function conn(m){const t=(await (await fetch('http://localhost:9333/json')).json()).find(t=>t.url.includes(m));const s=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>s.onopen=r);let id=0;const w=new Map();s.onmessage=e=>{const d=JSON.parse(e.data);w.get(d.id)?.(d.result?.exceptionDetails?'ERR '+d.result.exceptionDetails.exception?.description:d.result?.result?.value);};return e=>new Promise(r=>{w.set(++id,r);s.send(JSON.stringify({id,method:'Runtime.evaluate',params:{returnByValue:true,awaitPromise:true,expression:e}}))})}
const feed=await conn('x.com'),panel=await conn('panel.html');
const original=await panel('Cockpit.load()');
const DEF={minFollowers:null,maxFollowers:null,minFollowing:null,maxFollowing:null,minLikes:null,maxLikes:null,useFollowers:false,useFollowing:false,useLikes:false,showText:true,showMedia:true,showLinks:true,showQuotes:true,hideAds:true,articlesOnly:false};
const save=p=>panel(`Cockpit.save(${JSON.stringify(JSON.stringify({...DEF,...p}))})`);
const LOG=`(()=>{clearInterval(window.__t);window.__log=[];const t0=performance.now();let last='';window.__t=setInterval(()=>{const h=document.querySelector('social-cockpit-notice')?.shadowRoot;const b=h?.querySelector('.box');const r=b&&!b.hidden?b.getBoundingClientRect():null;const c=window.__socialCockpit.count();const vis=[...document.querySelectorAll('[role="article"][data-href]')].filter(p=>{const q=p.getBoundingClientRect();return q.height>0&&q.top<innerHeight&&q.bottom>60&&!p.closest('[data-social-cockpit-hidden]')&&!p.parentElement.closest('[role="article"]')}).length;const over=r&&b.classList.contains('sky')?[...document.querySelectorAll('[role="article"][data-href]')].filter(p=>{const q=p.getBoundingClientRect();return q.height>0&&!p.closest('[data-social-cockpit-hidden]')&&q.bottom>r.top+2&&q.top<r.bottom-2}).length:0;const s=[over?'OVER-POSTS':'',r?(b.classList.contains('sky')?'SKY':'PILL')+'@'+Math.round(r.top)+'h'+Math.round(r.height)+' "'+h.querySelector('span').textContent.replace(/\\d+/g,'#')+'"':'-','visible='+vis,document.documentElement.hasAttribute('data-social-cockpit-busy')?'busy':''].join(' ');if(s!==last){last=s;window.__log.push(Math.round(performance.now()-t0)+'ms '+s+' ['+c.shown+'/'+c.total+'] y='+Math.round(scrollY))}},50)})()`;
const px=Number(adb('shell','wm','density').match(/(\d+)\s*$/)[1])/160,tall=Number(adb('shell','wm','size').match(/x(\d+)/)[1]);
// The button's place in MainActivity.addButton, above the phone's own bar.
const tapBird=()=>adb('shell','input','tap',String(Math.round(40*px)),String(Math.round(tall-120*px)));const back=()=>adb('shell','input','keyevent','BACK');
const swipe=()=>adb('shell','input','swipe','540','1700','540','800','200');
const ALL={
 panel:[6,async()=>{tapBird();await sleep(1200);back();await sleep(900);tapBird();await sleep(150);back();await sleep(700);tapBird();await sleep(900);adb('shell','input','swipe','540','700','540','1100','250');}],
 strict:[14,async()=>{tapBird();await sleep(900);await save({useLikes:true,minLikes:5000});await sleep(1200);back();}],
 loosen:[7,async()=>{await save({useLikes:true,minLikes:5000});await sleep(2500);await save({});}],
 none:[14,async()=>{await save({useFollowers:true,minFollowers:900000000});}],
 rapid:[8,async()=>{for(const n of [10,100,1000,20,0]){await save({useLikes:true,minLikes:n});await sleep(200);}}],
 scrolled:[14,async()=>{for(let i=0;i<5;i++){swipe();await sleep(150)}await save({useLikes:true,minLikes:3000});await sleep(3000);for(let i=0;i<5;i++){swipe();await sleep(300)}}],
};
try{for(const c of cases){const[secs,act]=ALL[c];
 await save({});await feed('scrollTo(0,0)');await sleep(1500);
 const rec=spawn(ADB,['shell','screenrecord','--time-limit',String(secs),'--size','540x1200','--bit-rate','6000000',`/sdcard/sc-${c}.mp4`]);const done=new Promise(r=>rec.on('close',r));
 await sleep(700);await feed(LOG);await act();await done;await sleep(300);
 console.log('\n== '+c+'\n'+(await feed('clearInterval(window.__t);window.__log.join("\\n")')));
 adb('pull',`/sdcard/sc-${c}.mp4`,`${out}/${c}.mp4`);adb('shell','rm',`/sdcard/sc-${c}.mp4`);
}}finally{await save(JSON.parse(original)??{});await sleep(600)}
process.exit();
