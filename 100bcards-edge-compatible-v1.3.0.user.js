// ==UserScript==
// @name         100bcards 拆包助手 v1.3
// @namespace    local.100bcards.helper
// @version      1.3.0
// @description  基础包原生连抽加速；自动领基础包、货架、等级黄金包、升级宝箱与拆包；手机面板、存档、压缩存档码和可选 WebDAV 备份。
// @match        *://100bcards.com/*
// @match        *://www.100bcards.com/*
// @run-at       document-end
// @grant        none
// @noframes
// ==/UserScript==

/* 适配 2026-12-03 页面。仅调用游戏原有按钮，不修改冷却、概率或奖励数量。
 * 后台定时器受 Android/Edge 限制，拆包动画在后台可能等待回到前台。
 * 不安装远程依赖；只有手动云备份/恢复会向用户配置的 HTTPS 地址发送请求。
 */
(() => {
  'use strict';
  // 与已在手机成功运行的临时诊断脚本一样，使用 @grant none。
  // 启动标记和诊断按钮是普通页面元素，不依赖扩展菜单或 Shadow DOM。
  const VERSION = '1.3.0';
  const boot = {stage:'代码已执行，等待页面',error:'',show:null};
  function bootReport() {
    let storage='未检测';
    try {storage=localStorage.getItem('human-archive-pixel-2')?'已有游戏存档':'暂无游戏存档';}
    catch(e){storage='无法访问：'+e.name;}
    const el=document.getElementById('bc-helper');
    const rect=el?.getBoundingClientRect();
    const css=el?getComputedStyle(el):null;
    const info={scriptHandler:'免扩展 API 兼容模式',version:''};
    return [`100bcards v${VERSION}`,`阶段：${boot.stage}`,`页面：${location.origin}${location.pathname}`,
      `加载状态：${document.readyState}`,`管理器：${info?.scriptHandler||'未知'} ${info?.version||''}`,
      `游戏按钮：${document.getElementById('pouch')?'找到':'未找到'}`,`存储：${storage}`,
      `面板节点：${el?'存在':'不存在'}`,`样式：${css?css.display+' / '+css.visibility:'无'}`,
      `位置：${rect?[rect.x,rect.y,rect.width,rect.height].map(Math.round).join(', '):'无'}`,
      `游戏弹窗：${document.querySelector('dialog[open]')?'有，请先关闭':'无'}`,
      `错误：${boot.error||'无'}`,`浏览器：${navigator.userAgent}`].join('\n');
  }
  function bootFailed(e) {
    boot.stage='面板初始化失败';boot.error=String(e?.message||e).slice(0,200);
    const notice=document.createElement('button');
    notice.id='bc-helper-boot-error';notice.type='button';
    notice.textContent='拆包助手启动失败 · 点此查看原因';
    notice.style.cssText='position:fixed!important;display:block!important;visibility:visible!important;top:8px!important;left:8px!important;right:8px!important;z-index:2147483647!important;background:#721f29!important;color:white!important;padding:16px!important;border:0!important;border-radius:8px!important;font:16px sans-serif!important;';
    notice.onclick=()=>alert(bootReport());
    (document.body||document.documentElement).appendChild(notice);
    console.error('[100bcards helper]',e);
  }
  let launchBar = null;
  function createLaunchBar() {
    if(document.getElementById('bc-compatible-launch'))return;
    launchBar=document.createElement('div');launchBar.id='bc-compatible-launch';
    launchBar.style.cssText='position:fixed!important;display:flex!important;visibility:visible!important;opacity:1!important;align-items:center!important;gap:5px!important;left:8px!important;top:8px!important;z-index:2147483646!important;background:#145a32!important;color:white!important;padding:6px!important;border-radius:8px!important;font:13px/1.5 sans-serif!important;';
    const restore=document.createElement('button');restore.textContent='1.3 已执行 · 显示面板';
    const diagnostic=document.createElement('button');diagnostic.textContent='诊断';
    const dismiss=document.createElement('button');dismiss.textContent='×';dismiss.setAttribute('aria-label','隐藏启动提示');
    for(const b of [restore,diagnostic,dismiss]){b.type='button';b.style.cssText='font:13px/1.5 sans-serif!important;color:white!important;background:transparent!important;border:0!important;min-height:32px!important;padding:4px 7px!important;';launchBar.appendChild(b);}
    restore.onclick=()=>boot.show?boot.show():alert(bootReport());
    diagnostic.onclick=()=>alert(bootReport());dismiss.onclick=()=>launchBar.remove();
    (document.body||document.documentElement).appendChild(launchBar);
  }
  function launch() {
    try {createLaunchBar();initialize();}catch(e){bootFailed(e);}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',launch,{once:true});
  else launch();

  function initialize() {
  boot.stage='正在创建面板';
  const existing=document.getElementById('bc-helper');
  if(existing?.shadowRoot?.querySelector('.panel')) {
    boot.stage='已有面板，请勿重复安装';
    boot.show=()=>{
      existing.shadowRoot.querySelector('.panel').hidden=false;
      const bubble=existing.shadowRoot.getElementById('bubble');if(bubble)bubble.hidden=true;
      existing.style.setProperty('top','70px','important');existing.style.setProperty('left','8px','important');
      existing.style.setProperty('display','block','important');existing.style.setProperty('visibility','visible','important');
    };
    return;
  }
  existing?.remove();
  const SETTINGS = 'bc-helper-settings-v1';
  const STORE_KEY = 'human-archive-pixel-2', ROLLBACK = 'bc-helper-before-import-v1';
  const LOCK = 'bc-helper-automation-v1', LIMIT = 20 * 1024 * 1024;
  const defaults = {base:true,shelf:true,gold:true,chest:true,open:true,batch:true,famous:false,
    background:false,mute:true,keepAwake:false,interval:1200};
  let config = {...defaults};
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS) || '{}');
    for (const key of Object.keys(defaults)) {
      if (typeof saved[key] === typeof defaults[key]) config[key] = saved[key];
    }
  } catch {}
  config.interval = Math.max(800, Math.min(5000, Number(config.interval) || 1200));
  let running = false, acquiring = false, releaseLock = null, locked = false;
  let stale = false, busy = false, timer = 0, due = 0, errors = 0, ownerMarket = false;
  let manualUntil = 0, wakeLock = null, wakeFailed = false, maintenance = false;
  let lastFingerprint = '', lastProgress = performance.now(), lastMessage = '';
  let stateText = '已暂停 · 点击开始', last = null, settingsOpen = false;
  let batchRun = null;
  const logLines = [];

  // 游戏逻辑封装在闭包中；仅读取已保存状态和 DOM，所有游戏操作均点击原生按钮。
  const byId = id => document.getElementById(id);
  function readGameSave() {
    const raw=localStorage.getItem(STORE_KEY);
    if(!raw)throw new Error('游戏存档尚未初始化，请手动开一包后刷新');
    return JSON.parse(raw);
  }
  let cachedRaw=null,cachedSave=null;
  function currentSave() {
    const raw=localStorage.getItem(STORE_KEY);
    if(raw!==cachedRaw){cachedSave=raw?JSON.parse(raw):null;cachedRaw=raw;}
    return cachedSave;
  }
  const game = {
    ready() {
      try {
        const data=currentSave();
        return data && Array.isArray(data.keys) && data.level && data.packs &&
          ['pouch','againButton','homeButton','marketButton','levelChest','soundButton',
            'marketGrid','levelDialog','personCard','cardStage','levelNum','levelBar']
            .every(id => byId(id)) && byId('againButton').parentElement;
      } catch { return false; }
    },
    snapshot() {
      // 只读；刷新货架由原生市场按钮/计时器负责。
      const save = currentSave(),m = save.market;
      const screen=document.body.dataset.screen || 'home';
      const cta=byId('againButton').parentElement,card=byId('personCard');
      const shownLevel=Number(byId('levelNum').textContent.replace(/[^0-9]/g,''));
      const shownCharge=byId('levelBar').querySelectorAll('.on').length;
      const batchButton=byId('baseBatchButton');
      // 按钮在撕包动画开始时已禁用，早于 card.inert；避免把这一阶段误判为已结束。
      const batch=!!(card.inert || batchButton?.disabled);
      const batchReady=screen==='home' && !!batchButton && !batchButton.disabled &&
        !batchButton.closest('[hidden]') && batchButton.getClientRects().length>0;
      const resultSource=screen==='result' && cta.hidden && !batch ? 'manual' : 'home';
      const opening=byId('pouch').getAttribute('aria-busy')==='true';
      const swapping=byId('stage').classList.contains('swapping');
      const grip=byId('packWrap').classList.contains('gripped');
      const chestBusy=byId('levelChest').getAttribute('aria-busy')==='true';
      const dialog=!!document.querySelector('dialog[open]');
      const displayedDraws=byId('homeCount')?.querySelector('strong')?.textContent.replace(/[,\s]/g,'');
      const currentSlot = '15m#' + Math.floor(Date.now() / 900000);
      const shelfFresh = m?.slot === currentSlot;
      return {cards:save.keys.length,draws:save.draws,level:save.level.lv,
        packs:{...save.packs},current:save.currentPack,chests:save.chests || 0,
        chestReady:Math.max(0,(save.chests||0)-Math.max(0,save.level.lv-shownLevel)),
        sound:save.sound,screen,resultSource,opening,swapping,batch,batchReady,
        batchAvailable:!!batchButton,grip,chestBusy,
        chargeBusy:screen==='home' && (shownLevel!==save.level.lv || shownCharge!==save.level.charge || !!document.querySelector('.exp-tag')),
        dialog,levelDialog:!byId('levelDialog').hidden,
        storageIssue:/^\d+$/.test(displayedDraws||'') && Number(displayedDraws)!==save.draws,
        baseMs:m ? Math.max(0,(m.baseAt||0)+300000-Date.now()) : 0,
        goldLevel:(Math.floor((m?.goldClaimLevel ?? (m?.goldClaims||0)*10)/10)+1)*10,
        shelfCount:shelfFresh ? Math.max(0,6-m.claimed.length) : 6,
        shelfMs:900000-(Date.now()%900000),canAdvance:screen==='result' && !batch &&
          !dialog && !cta.hidden && !cta.classList.contains('waiting') &&
          !byId('cardStage').classList.contains('advancing')};
    },
    exportRaw() { return JSON.stringify(readGameSave()); },
    validateCard(key) {
      if(typeof key!=='string'||!/^\d{1,12}:\d{1,4}$/.test(key))return false;
      const [id,age]=key.split(':').map(Number);return id>=1 && id<=100000000000 && age<1464;
    },
    validatePack:key => typeof key==='string' && /^[a-zA-Z][a-zA-Z0-9]*:(1|3|5|10)$/.test(key),
  };
  const host = document.createElement('div');
  host.id = 'bc-helper'; host.translate = false;
  host.setAttribute('data-no-translate','');
  host.style.cssText = 'all:initial;position:fixed!important;display:block!important;visibility:visible!important;opacity:1!important;z-index:2147483000!important;right:12px;top:70px;max-width:calc(100vw - 24px);font:14px system-ui,sans-serif;color-scheme:dark;';
  (document.body||document.documentElement).appendChild(host);
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = `
    <style>
    :host{all:initial;font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;color:#ecebf3;font-size:14px;color-scheme:dark}
    *{box-sizing:border-box} [hidden]{display:none!important}
    button,input,select,textarea{font:inherit} button{touch-action:manipulation;cursor:pointer;color:inherit}
    button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #f8d77b;outline-offset:3px}
    .panel{width:332px;max-width:calc(100vw - 24px);max-height:calc(100vh - 88px);max-height:calc(100dvh - 88px);overflow:auto;overscroll-behavior:contain;border:1px solid #55505f;border-radius:20px;background:rgba(29,27,40,.97);box-shadow:0 18px 50px #0005;padding:15px}
    header{display:flex;align-items:center;gap:10px;margin-bottom:8px;touch-action:none;cursor:move}
    h1{font-size:17px;line-height:1.4;letter-spacing:.5px;color:#f4d477;margin:0;flex:1}
    .gear{border:0;background:none;font-size:23px;width:40px;height:40px;padding:0;color:#aca7bd}
    .dot{width:9px;height:9px;border-radius:50%;background:#9993a7;flex:none}.dot.on{background:#43dc86;box-shadow:0 0 13px #43dc8670}
    .row{display:flex;align-items:center;gap:8px;min-height:44px}.name{font-size:16px;flex:1;white-space:nowrap}.sub{font-size:11px;color:#9b95aa;margin-left:5px}
    .value{color:#b5afc2;font-size:12px;text-align:right;white-space:nowrap;max-width:90px;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
    .switch{position:relative;flex:none;width:48px;height:44px;border:0;background:transparent;padding:0}
    .switch:before{content:"";position:absolute;inset:10px 0;border-radius:20px;background:#625d70;transition:background .15s}
    .switch:after{content:"";position:absolute;top:13px;left:3px;width:18px;height:18px;background:white;border-radius:50%;transition:transform .15s}
    .switch[aria-checked=true]:before{background:#35ce78}.switch[aria-checked=true]:after{transform:translateX(24px)}
    hr{border:0;border-top:1px solid #484252;margin:10px 0}.stats{font-size:13px;line-height:1.8;color:#b9b3c5}.stats b{color:#f1edf8}
    .buttons{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}
    .buttons button,.wide{min-height:42px;border:1px solid #625c70;background:#ffffff0a;border-radius:10px;padding:8px}
    #toggle{border-color:#b49a59;color:#ffe4a0}.log{font-size:11px;color:#aaa2b7;margin:11px 0 0;line-height:1.6;overflow-wrap:anywhere}
    #bubble{width:54px;height:54px;border:1px solid #b49a59;border-radius:50%;background:#262134;color:#ffda80;font-size:13px;box-shadow:0 5px 20px #0006}
    .notice{font-size:11px;line-height:1.65;color:#b4abbd;margin:10px 0 0}
    #settings{border-top:1px solid #484252;margin-top:12px;padding-top:12px}
    label{display:block;font-size:12px;line-height:1.7;margin:8px 0}input,select{display:block;width:100%;border:1px solid #696074;border-radius:7px;padding:9px;background:#14121d;color:#f4f0f8;min-width:0}
    details{font-size:12px;margin-top:10px}summary{cursor:pointer;min-height:30px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.65 system-ui;color:#bbb3c7}
    .wide{width:100%;margin-top:7px}.bad{color:#ffb0a7}
    #codeBox{margin-top:10px;padding-top:10px;border-top:1px solid #484252}
    #codeInput{display:block;width:100%;min-height:84px;resize:vertical;border:1px solid #696074;border-radius:7px;padding:8px;background:#14121d;color:#f4f0f8;font:12px/1.45 ui-monospace,monospace;word-break:break-all}
    #codeBox .buttons{margin-top:8px}
    @media(max-width:350px){.panel{padding:12px}.name{font-size:14px}.sub{font-size:10px}.row{gap:5px}h1{font-size:15px}}
    </style>
    <section class="panel" aria-label="自动领包与拆包控制面板">
      <header><h1>自动领包 / 拆包</h1><button class="gear" id="gear" aria-label="设置" aria-expanded="false">⚙</button><i class="dot" id="dot"></i></header>
      <div id="claimRows"></div><hr><div id="actionRows"></div>
      <p class="notice" id="batchNote">基础包连抽满 20 级启用，一轮会开完现有基础包。连抽中暂停仅停止后续任务；立即停止请刷新页面。</p><hr>
      <div class="stats" id="stats">正在检测游戏…</div>
      <div class="buttons">
        <button id="toggle">开始</button><button id="hide">隐藏</button>
        <button id="export">导出存档</button><button id="import">导入存档</button>
        <button id="codeOut">复制存档码</button><button id="codeIn">导入存档码</button>
        <button id="cloudUp">云备份</button><button id="cloudDown">云恢复</button>
      </div>
      <div class="log" id="status" role="status" aria-live="polite">已暂停 · 点击开始</div>
      <div id="codeBox" hidden>
        <label>存档码（自动忽略空格与换行）<textarea id="codeInput" rows="4" spellcheck="false" placeholder="粘贴 100BC1:... 存档码"></textarea></label>
        <div class="buttons">
          <button id="codePaste">粘贴剪贴板</button><button id="codeApply">确认导入</button>
          <button id="codeCopy">复制内容</button><button id="codeClose">关闭</button>
        </div>
        <p class="notice" id="codeHint">离线压缩编码，不经过服务器；粘贴后自动校验完整性并保留导入前备份。</p>
      </div>
      <div id="settings" hidden>
        <label>操作间隔<select id="interval"><option value="800">0.8 秒</option><option value="1200">1.2 秒（默认）</option><option value="2000">2 秒</option><option value="5000">5 秒</option></select></label>
        <div id="wakeRow"></div>
        <p class="notice">后台开关允许页面隐藏时继续计时/领包。拆包动画可能等回到前台；锁屏或系统冻结后无法继续。姓名包留待手动填写。</p>
        <details id="cloudSettings"><summary>云备份设置（可选 WebDAV）</summary>
          <label>HTTPS 文件完整地址<input id="cloudURL" type="url" placeholder="https://你的网盘/dav/100bcards.json" autocomplete="off"></label>
          <label>用户名<input id="cloudUser" autocomplete="off"></label>
          <label>应用密码<input id="cloudPass" type="password" autocomplete="off"></label>
          <p class="notice">仅保存在本页内存，刷新后清除。本版需要网盘支持本站跨域访问（CORS）；不支持时请用本地导出后上传网盘。点击云备份会覆盖此地址的文件；没有 WebDAV 时，请导出文件后上传自己的网盘。</p>
        </details>
        <button id="rollback" class="wide">恢复导入前的本地备份</button>
        <button id="diagnose" class="wide">兼容性检查</button>
        <details><summary>操作日志</summary><pre id="logs"></pre></details>
        <p class="notice">v${VERSION} · 每次刷新后手动开始。只在一个游戏标签页运行。</p>
      </div>
    </section>
    <button id="bubble" hidden aria-label="展开自动拆包面板">拆包</button>
    <input id="file" type="file" accept="application/json,.json" hidden>
  `;
  const $ = id => root.getElementById(id);
  const features = [
    ['base','基础包 ×5','5min'],['shelf','货架 6 格','15min'],
    ['gold','黄金包','按等级领'],['chest','升级宝箱','每级'],
    ['open','自动拆包',''],['batch','基础包连抽','原生加速'],['famous','黄金名人包','开着才拆'],
    ['background','后台运行','尽力'],['mute','静音','游戏音效'],
    ['keepAwake','保持亮屏','前台有效']
  ];
  for (const [i,[key,label,sub]] of features.entries()) {
    const row = document.createElement('div'); row.className = 'row';
    row.innerHTML = `<span class="name">${label}<span class="sub">${sub}</span></span><span class="value" id="v-${key}"></span><button class="switch" id="s-${key}" role="switch" aria-label="${label}" aria-checked="${config[key]}"></button>`;
    $(i<4 ? 'claimRows' : key==='keepAwake' ? 'wakeRow' : 'actionRows').appendChild(row);
    $('s-'+key).onclick = () => {
      config[key] = !config[key]; persist();
      log(label + (config[key] ? '：开' : '：关'));
      if ((key==='batch'||key==='open') && !config[key] && last?.batch)
        log('开关从下一轮生效；本轮连抽仍会完成，需要立即停止请刷新');
      if (key === 'mute') applyMute(true);
      if (key === 'keepAwake') { wakeFailed=false; updateWake(); }
      paint();
    };
  }
  function log(message) {
    if (message === lastMessage) return;
    lastMessage = message;
    const text = new Date().toLocaleTimeString('zh-CN',{hour12:false}) + ' ' + message;
    logLines.unshift(text); logLines.length = Math.min(logLines.length,30);
    $('logs').textContent = logLines.join('\n');
  }
  function persist() {
    try { localStorage.setItem(SETTINGS,JSON.stringify(config)); }
    catch { log('设置保存失败；请检查浏览器存储空间'); }
  }
  function countdown(ms) {
    const n=Math.ceil(Math.max(0,ms)/1000);
    return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  }
  function countPacks(packs) { return Object.values(packs).reduce((a,b)=>a+b,0); }
  function eligible(key) {
    const kind=key.split(':')[0];
    return !['past','namesake'].includes(kind) && (config.famous || kind!=='goldFamous');
  }
  function paint() {
    for (const [key] of features) $('s-'+key).setAttribute('aria-checked',String(config[key]));
    $('toggle').textContent = acquiring ? '正在启动…' : running ? last?.batch?'停止后续':'暂停' : '开始';
    $('dot').classList.toggle('on',running);
    $('status').textContent = stateText;
    if (!last) return;
    const s=last, total=countPacks(s.packs), types=Object.values(s.packs).filter(n=>n>0).length;
    $('v-base').textContent = s.baseMs ? countdown(s.baseMs) : '可领取';
    $('v-shelf').textContent = s.shelfCount ? s.shelfCount+' 格可领' : countdown(s.shelfMs);
    $('v-gold').textContent = s.level>=s.goldLevel ? '可领取' : 'Lv.'+s.goldLevel;
    $('v-chest').textContent = s.chests ? s.chests+' 个' : '无';
    $('v-open').textContent = total ? total+' 包' : '没包';
    $('v-batch').textContent = s.batch ? '余 '+(s.packs['base:1']||0)+' 包' :
      !config.batch ? '已关闭' : !s.batchAvailable ? '普通拆包' : s.level<20 ? 'Lv.20 解锁' :
      !config.open ? '随拆包关闭' : (s.packs['base:1']||0)+' 包待抽';
    $('batchNote').textContent = s.batch ?
      '网站连抽进行中，关闭开关或停止后续任务都不会中断本轮。需要立即停止请刷新页面，重新开始需手动点击。' :
      '基础包连抽满 20 级启用，一轮会开完现有基础包。连抽中暂停仅停止后续任务；立即停止请刷新页面。';
    $('v-famous').textContent = (s.packs['goldFamous:1']||0)+' 包';
    $('v-background').textContent = document.hidden ? config.background?'后台计时':'已挂起' : '前台';
    $('v-mute').textContent = s.sound ? '有声音' : '已静音';
    $('v-keepAwake').textContent = wakeLock ? '已保持' : wakeFailed ? '不可用' : '待机';
    const names={home:'主页',result:'卡片',market:'市场',binder:'图鉴',trophy:'奖杯'};
    $('stats').innerHTML = `收录 <b>${s.cards}</b> 张 · 已开 <b>${s.draws}</b> 包 · Lv.${s.level}<br>手上 ${total} 包（${types} 种）· ${names[s.screen]||'其他页面'}`;
  }
  function click(id) {
    const el=document.getElementById(id);
    if (!el || el.disabled) return false;
    el.click(); return true;
  }
  function applyMute(force=false) {
    if (!game.ready() || (!force && !running)) return;
    if (game.snapshot().sound === config.mute) click('soundButton');
  }
  async function updateWake() {
    if ((!running || !config.keepAwake || document.hidden) && wakeLock) {
      const old=wakeLock;wakeLock=null;await old.release().catch(()=>{});
    }
    if (!running || !config.keepAwake || document.hidden || wakeLock || wakeFailed) return;
    if (!navigator.wakeLock) { wakeFailed=true;return; }
    try {
      const lock=await navigator.wakeLock.request('screen');
      if (!running || !config.keepAwake || document.hidden) {await lock.release();return;}
      wakeLock=lock;
      lock.addEventListener('release',()=>{if(wakeLock===lock)wakeLock=null;paint();});
    } catch { wakeFailed=true;log('亮屏请求未获浏览器允许'); }
    paint();
  }
  async function start() {
    if (running || acquiring || maintenance) return;
    if (stale) {stateText='另一个标签页改过存档，请刷新本页后再开始';paint();return;}
    if (!game.ready()) {stateText='未识别游戏接口：请刷新；仍失败则需要更新脚本';paint();return;}
    // 本轮连抽未结束时暂停仍持有互斥锁，恢复只需启用后续调度。
    if (locked) {running=true;errors=0;due=0;lastProgress=performance.now();stateText='已恢复后续任务';updateWake();paint();return;}
    if (!navigator.locks) {stateText='浏览器不支持标签页互斥锁，请更新 Edge';paint();return;}
    acquiring=true;paint();
    try {
      await navigator.locks.request(LOCK,{ifAvailable:true},async lock=>{
        acquiring=false;
        if (!lock) {stateText='另一标签页正在运行或导入，请先暂停它';paint();return;}
        locked=true;running=true;errors=0;due=0;lastProgress=performance.now();
        stateText='运行中';log('自动操作已开始');applyMute();updateWake();paint();
        await new Promise(resolve=>{releaseLock=resolve;});
        locked=false;releaseLock=null;
      });
    } catch { acquiring=false;running=false;stateText='启动失败：浏览器互斥锁不可用';paint(); }
  }
  function pause(message='已暂停') {
    running=false;ownerMarket=false;stateText=message;
    const nativeBatch=!!(byId('baseBatchButton')?.disabled || byId('personCard')?.inert);
    if (nativeBatch) stateText=message+' · 本轮连抽仍会完成；立即停止请刷新';
    else releaseLock?.();
    updateWake();log(stateText);paint();
  }
  function acted(message) {due=performance.now()+config.interval;log(message);stateText=message;}
  function claimNeeded(s) {
    return s.level>=2 && ((config.base && !s.baseMs) || (config.shelf && s.shelfCount>0) ||
      (config.gold && s.level>=s.goldLevel));
  }
  function step(s) {
    if (s.storageIssue) {pause('检测到未保存进度，已暂停；导出仅含上次已保存进度');return;}
    if (s.batch) {
      const done=batchRun ? Math.max(0,s.draws-batchRun.draws) : null;
      stateText=document.hidden ? '基础包连抽等待前台' :
        '网站基础包连抽中 · '+(done===null?'':('已开 '+done+' 包 · '))+'余 '+(s.packs['base:1']||0)+' 包';
      return;
    }
    if (s.dialog) {stateText='等待你处理游戏弹窗';lastProgress=performance.now();return;}
    if (s.levelDialog) {click('levelDialogOk');acted('已确认升级');return;}
    if (s.opening || s.swapping || s.grip || s.chestBusy) {stateText=document.hidden?'后台动画等待前台':'等待游戏动画';return;}
    if (s.screen==='binder' || s.screen==='trophy' || (s.screen==='result' && s.resultSource==='manual')) {
      stateText='正在浏览图鉴/奖杯；回到主页后继续';lastProgress=performance.now();return;
    }
    if (s.screen==='result') {
      if (!config.open) {stateText='拆包开关已关，等待返回主页';lastProgress=performance.now();return;}
      if (s.canAdvance) {click('againButton');acted('翻到下一张 / 返回开包');}
      else stateText='等待卡片展示';
      return;
    }
    if (s.screen==='market') {
      let selector=null;
      if (config.base && !s.baseMs) selector='[data-base]:not(:disabled)';
      else if (config.gold && s.level>=s.goldLevel) selector='[data-free]:not(:disabled)';
      else if (config.shelf && s.shelfCount) selector='#marketGrid [data-claim]:not(:disabled)';
      if (selector) {
        const button=document.getElementById('marketView').querySelector(selector);
        if (button) {button.click();acted('已领取市场卡包');return;}
        stateText='等待货架刷新';return;
      }
      if (ownerMarket) {click('homeButton');ownerMarket=false;acted('领包完成，返回主页');}
      else {stateText='市场领取完成；回主页可继续拆包';lastProgress=performance.now();}
      return;
    }
    if (s.screen!=='home') {stateText='等待回到主页';lastProgress=performance.now();return;}
    // 先等经验动画结束，使宝箱数量和等级条件与游戏界面一致。
    if (s.chargeBusy) {stateText=document.hidden?'经验动画等待前台':'等待经验入账动画';return;}
    if (claimNeeded(s)) {click('marketButton');ownerMarket=true;acted('前往市场领包');return;}
    if (config.chest && s.chestReady>0) {click('levelChest');acted('领取升级宝箱');return;}
    if (!config.open) {stateText='自动领包中 · 拆包已关闭';lastProgress=performance.now();return;}
    const keys=Object.keys(s.packs).filter(k=>s.packs[k]>0 && eligible(k));
    const preferBase=config.batch && s.batchAvailable && s.level>=20 && keys.includes('base:1');
    const next=preferBase ? 'base:1' : keys.includes(s.current)?s.current:keys[0];
    if (!next) {stateText=countPacks(s.packs)?'等待可拆包（保留黄金名人包 / 姓名包）':'等待下一批卡包';lastProgress=performance.now();return;}
    if (next!==s.current) {
      const button=document.querySelector('#tray [data-pack="'+CSS.escape(next)+'"]');
      if (button) {button.click();acted('切换卡包');} else stateText='等待卡包列表更新';
      return;
    }
    if (config.batch && next==='base:1' && s.level>=20 && s.batchReady) {
      if (click('baseBatchButton')) {
        batchRun={draws:s.draws,at:performance.now()};
        acted('已启动网站基础包连抽');
        return;
      }
    }
    click('pouch');acted('正在拆包');
  }
  function tick() {
    clearTimeout(timer);
    try {
      if (game.ready()) {
        last=game.snapshot();
        if (batchRun && !last.batch) {
          log('本轮连抽完成：'+Math.max(0,last.draws-batchRun.draws)+' 包，用时 '+
            ((performance.now()-batchRun.at)/1000).toFixed(1)+' 秒');
          batchRun=null;
        }
        if (!running && locked && !last.batch) {
          releaseLock?.();
          if (stateText.includes('本轮连抽仍会完成')) stateText='本轮连抽已结束 · 后续任务已暂停';
        }
        if (running && locked && !busy && !maintenance) {
          const fp=JSON.stringify([last.draws,last.cards,last.level,last.packs,last.chests,last.screen,last.opening,last.chargeBusy]);
          if (fp!==lastFingerprint) {lastFingerprint=fp;lastProgress=performance.now();}
          if (document.hidden && !config.background) stateText='页面在后台，已挂起；回前台继续';
          else if (performance.now()>=due && performance.now()>=manualUntil) {
            busy=true;try {step(last);errors=0;}finally{busy=false;}
          }
          // 冻结/隐藏不计入卡住超时，不通过重抽或改存档来恢复。
          if (!document.hidden && performance.now()-lastProgress>120000) pause('连续 2 分钟无进展，已暂停；检查游戏弹窗后重试');
        }
      } else if (running) pause('游戏接口变化，已停止；请更新脚本');
      else if (!game.ready()) stateText='游戏未就绪：请刷新；首次使用可先手动开一包';
      paint();
    } catch (e) {
      errors++;stateText='操作异常：'+String(e.message||e).slice(0,100);log(stateText);
      if (errors>=3) pause('连续操作异常，已暂停；请刷新后重试');
    } finally { timer=setTimeout(tick,document.hidden?2000:500); }
  }

  function download(text,name) {
    const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=name;a.style.display='none';
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function backupText(pretty=true) {
    if (stale) throw new Error('其他标签页改过存档，请先刷新再导出');
    if (!game.ready()) throw new Error('游戏尚未就绪');
    return JSON.stringify({format:'100bcards-helper',version:1,script:VERSION,
      createdAt:new Date().toISOString(),origin:location.origin,storageKey:STORE_KEY,
      save:JSON.parse(game.exportRaw())},null,pretty?2:0);
  }
  const CODE_PREFIX='100BC1:', CODE_SALT='100bcards-helper-save-code-v1', CODE_WARN=4000;
  function bytesToBase64Url(bytes) {
    let bin='';
    for(let i=0;i<bytes.length;i+=8192)bin+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }
  function base64UrlToBytes(text) {
    if(!text || !/^[A-Za-z0-9\-_]+$/.test(text))throw new Error('存档码格式无效');
    const pad=(4-text.length%4)%4;
    const bin=atob(text.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat(pad));
    const out=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
    return out;
  }
  async function readStreamBytes(stream,limit,limitErr) {
    const reader=stream.getReader(),chunks=[];let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(limit && size>limit){await reader.cancel();throw new Error(limitErr);}
      chunks.push(value);
    }
    const out=new Uint8Array(size);let offset=0;
    for(const c of chunks){out.set(c,offset);offset+=c.length;}
    return out;
  }
  async function runGzip(bytes,mode,limit,limitErr) {
    const Ctor=mode==='compress'?globalThis.CompressionStream:globalThis.DecompressionStream;
    if(typeof Ctor!=='function')throw new Error('当前浏览器不支持压缩存档码，请改用导出/导入文件');
    const ts=new Ctor('gzip'),writer=ts.writable.getWriter();
    const reading=readStreamBytes(ts.readable,limit,limitErr);
    try{await writer.write(bytes);await writer.close();}
    catch(e){await writer.abort(e).catch(()=>{});throw e;}
    return await reading;
  }
  async function saveCodeSig(b64) {
    if(!globalThis.crypto?.subtle)throw new Error('当前环境不支持完整性校验，请使用 HTTPS 页面');
    const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(CODE_SALT+':'+b64));
    return Array.from(new Uint8Array(buf).subarray(0,8),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function encodeSaveCode() {
    const json=backupText(false);
    const b64=bytesToBase64Url(await runGzip(new TextEncoder().encode(json),'compress',LIMIT,'压缩后存档超过 20 MB'));
    return CODE_PREFIX+b64+'.'+(await saveCodeSig(b64));
  }
  async function decodeSaveCode(input) {
    const clean=String(input||'').replace(/\s+/g,'');
    if(!clean)throw new Error('请先粘贴存档码');
    if(clean.length>LIMIT)throw new Error('存档码超过 20 MB');
    if(!clean.startsWith(CODE_PREFIX))throw new Error('存档码格式无效：需以 100BC1: 开头');
    const body=clean.slice(CODE_PREFIX.length),dot=body.lastIndexOf('.');
    if(dot<=0)throw new Error('存档码格式无效或被截断');
    const b64=body.slice(0,dot),sig=body.slice(dot+1);
    if(!/^[0-9a-f]{16}$/i.test(sig))throw new Error('存档码校验段无效');
    if((await saveCodeSig(b64))!==sig.toLowerCase())throw new Error('存档码校验失败：内容不完整或已被修改（可能被复制截断），未写入');
    try {
      const bytes=await runGzip(base64UrlToBytes(b64),'decompress',LIMIT,'存档码解压后超过 20 MB');
      return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    } catch(e) {
      if(String(e?.message||e).includes('超过 20 MB'))throw e;
      throw new Error('存档码解压失败，内容可能已损坏');
    }
  }
  const isObject=v=>v!==null && typeof v==='object' && !Array.isArray(v);
  const nonnegative=v=>Number.isSafeInteger(v)&&v>=0;
  function parseBackup(text) {
    if (typeof text!=='string' || new Blob([text]).size>LIMIT) throw new Error('存档超过 20 MB 或内容无效');
    let payload;
    try {payload=JSON.parse(text);}catch{throw new Error('不是有效的 JSON 存档');}
    if (!isObject(payload)) throw new Error('存档必须是对象');
    if ('format' in payload && (payload.format!=='100bcards-helper' || payload.version!==1 || payload.storageKey!==STORE_KEY)) throw new Error('不支持的存档格式/版本');
    const data=payload.format==='100bcards-helper'?payload.save:payload;
    if (!isObject(data) || !Array.isArray(data.keys) || !data.keys.every(k=>game.validateCard(k)) ||
        !nonnegative(data.draws) || !isObject(data.packs) ||
        !Object.entries(data.packs).every(([k,n])=>game.validatePack(k)&&nonnegative(n)) ||
        !isObject(data.level) || !Number.isSafeInteger(data.level.lv) || data.level.lv<1 ||
        !Number.isInteger(data.level.charge) || data.level.charge<0 || data.level.charge>=10 ||
        !nonnegative(data.chests) || data.baseLimited!==true || !game.validatePack(data.currentPack) ||
        !Array.isArray(data.favorites) || !data.favorites.every(k=>data.keys.includes(k))) {
      throw new Error('存档字段不完整或与当前游戏不兼容，未写入');
    }
    // 拒绝会被游戏读取时直接清空/重置的关键嵌套字段。
    if (data.market!==null && (!isObject(data.market) || !Array.isArray(data.market.offers) ||
        data.market.offers.length!==6 || !data.market.offers.every(k=>game.validatePack(k)) ||
        !Array.isArray(data.market.claimed) || !data.market.claimed.every(i=>Number.isInteger(i)&&i>=0&&i<6) ||
        !Number.isFinite(data.market.baseAt))) throw new Error('市场存档不完整');
    const validPending=p=>p===null || (isObject(p) && Array.isArray(p.cards) &&
      [1,5].includes(p.cards.length) && p.cards.every(k=>game.validateCard(k)) && game.validatePack(p.pack) &&
      Array.isArray(p.queue) && (p.rest===undefined || (Array.isArray(p.rest) && p.rest.length<10 &&
        p.rest.every(c=>isObject(c)&&game.validateCard(c.key)&&Number.isInteger(c.tier)&&c.tier>=0&&c.tier<=4&&Array.isArray(c.queue)))));
    if (!validPending(data.pending) || !isObject(data.parked) ||
        !Object.entries(data.parked).every(([k,p])=>game.validatePack(k)&&validPending(p))) throw new Error('未拆卡包的存档不完整');
    const scan=[data];let nodes=0;
    while(scan.length){const v=scan.pop();if(!v||typeof v!=='object')continue;if(++nodes>500000)throw new Error('存档结构过大');
      for(const [k,x] of Object.entries(v)){if(['__proto__','constructor','prototype'].includes(k))throw new Error('存档包含不支持的字段');if(x&&typeof x==='object')scan.push(x);}}
    return data;
  }
  async function withMaintenance(action) {
    if (maintenance) throw new Error('另一个存档操作正在进行');
    maintenance=true;pause('存档操作中，自动操作已暂停');
    try {
      if (game.ready() && game.snapshot().batch) throw new Error('本轮连抽尚未结束；请等连抽结束或刷新后再操作存档');
      if (!navigator.locks) throw new Error('浏览器不支持安全导入锁');
      await navigator.locks.request(LOCK,{ifAvailable:true},async lock=>{
        if (!lock) throw new Error('另一标签页正在自动操作，请先暂停它');
        if (stale) throw new Error('其他标签页改过存档，请先刷新本页');
        if (!game.ready()) throw new Error('游戏接口未就绪');
        const s=game.snapshot();
        if (s.opening||s.batch||s.swapping||s.chestBusy||s.chargeBusy||s.grip) throw new Error('游戏动画尚未结束，稍后重试');
        await action();
      });
    } finally {maintenance=false;}
  }
  async function restore(text) {
    const data=parseBackup(text);
    await withMaintenance(async()=>{
      const current=readGameSave();
      if (!confirm(`恢复将替换当前进度。\n当前：${current.keys.length} 张 / ${current.draws} 包 / Lv.${current.level.lv}\n导入：${data.keys.length} 张 / ${data.draws} 包 / Lv.${data.level.lv}\n\n会先保存一份导入前的本地备份。继续？`)) {stateText='已取消恢复';return;}
      const before=game.exportRaw(),raw=JSON.stringify(data);
      // 先保底，后覆盖；空间不够或校验失败就中止。
      localStorage.setItem(ROLLBACK,before);
      if (localStorage.getItem(ROLLBACK)!==before) throw new Error('导入前备份校验失败');
      try {
        localStorage.setItem(STORE_KEY,raw);
        if(localStorage.getItem(STORE_KEY)!==raw)throw new Error('存档写入校验失败');
      } catch(e) {localStorage.setItem(STORE_KEY,before);throw e;}
      location.reload();
    });
  }
  function getCloud() {
    const value=$('cloudURL').value.trim();
    let url;try{url=new URL(value);}catch{throw new Error('请在设置中填写 WebDAV 的 HTTPS 文件完整地址');}
    if(url.protocol!=='https:'||url.username||url.password||url.hash)throw new Error('云地址必须是 HTTPS，用户名密码请填在独立字段');
    const user=$('cloudUser').value,password=$('cloudPass').value;
    const headers={};
    if(user||password){
      const bytes=new TextEncoder().encode(user+':'+password);
      headers.Authorization='Basic '+btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
    }
    return {url,headers};
  }
  async function cloudRequest(method,body) {
    const {url,headers}=getCloud();
    if(body)headers['Content-Type']='application/json;charset=utf-8';
    // 本兼容版使用浏览器 fetch，服务器必须允许本站跨域访问。
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
    try {
      const r=await fetch(url.href,{method,headers,body,mode:'cors',credentials:'omit',
        redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal});
      if(!r.ok)throw new Error('云服务返回 HTTP '+r.status);
      if(method==='PUT')return '';
      if(Number(r.headers.get('Content-Length')||0)>LIMIT)throw new Error('云存档超过 20 MB');
      const reader=r.body.getReader(),chunks=[];let size=0;
      for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;
        if(size>LIMIT){await reader.cancel();throw new Error('云存档超过 20 MB');}chunks.push(value);}
      return await new Blob(chunks).text();
    } catch(e) {
      if(e.name==='AbortError')throw new Error('云请求超时，未确认成功');
      if(e instanceof TypeError)throw new Error('云请求失败：检查网络、HTTPS 和服务器 CORS 配置');
      throw e;
    } finally {clearTimeout(timeout);}
  }
  function report(e) {stateText=String(e.message||e).slice(0,150);log(stateText);paint();alert(stateText);}
  function handle(fn) {return ()=>Promise.resolve().then(fn).catch(report);}
  $('toggle').onclick=()=>running?pause():start();
  $('hide').onclick=()=>{root.querySelector('.panel').hidden=true;$('bubble').hidden=false;clampPosition();};
  $('bubble').onclick=()=>{root.querySelector('.panel').hidden=false;$('bubble').hidden=true;clampPosition();};
  function openSettings() {settingsOpen=true;$('settings').hidden=false;$('gear').setAttribute('aria-expanded','true');clampPosition();}
  $('gear').onclick=()=>{settingsOpen=!settingsOpen;$('settings').hidden=!settingsOpen;$('gear').setAttribute('aria-expanded',String(settingsOpen));clampPosition();};
  $('interval').value=String(config.interval);
  $('interval').onchange=()=>{config.interval=Number($('interval').value);persist();};
  function openCodeBox(text='',hint='') {
    $('codeBox').hidden=false;$('codeInput').value=text;
    $('codeHint').textContent=hint||'离线压缩编码，不经过服务器；粘贴后自动校验完整性并保留导入前备份。';
    clampPosition();
  }
  function closeCodeBox() {$('codeBox').hidden=true;$('codeInput').value='';clampPosition();}
  $('export').onclick=handle(()=>{download(backupText(),'100bcards-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json');stateText='已请求下载存档，请检查 Edge 下载列表';log(stateText);paint();});
  $('import').onclick=()=>{pause('请选择存档文件');$('file').value='';$('file').click();};
  $('file').onchange=handle(async()=>{const file=$('file').files[0];if(!file)return;if(file.size>LIMIT)throw new Error('文件超过 20 MB');await restore(await file.text());});
  $('codeOut').onclick=handle(async()=>{
    const code=await encodeSaveCode();
    const note=code.length>CODE_WARN?'；字数较多，微信单条可能截断，建议发备忘录/云剪贴板或改用导出文件':'，可直接粘贴迁移';
    try {
      if(!navigator.clipboard?.writeText)throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(code);
      stateText='已复制存档码（'+code.length+' 字符）'+note;
      log(stateText);paint();
    } catch {
      openCodeBox(code,'浏览器限制自动写入剪贴板，请全选下方内容手动复制（'+code.length+' 字符'+note+'）。');
      $('codeInput').focus();$('codeInput').select();
      stateText='已生成存档码（'+code.length+' 字符），请手动复制';
      log(stateText);paint();
    }
  });
  $('codeIn').onclick=()=>{pause('请粘贴存档码');openCodeBox('','粘贴 100BC1:... 存档码后点击“确认导入”（自动忽略空格与换行）。');$('codeInput').focus();};
  $('codePaste').onclick=handle(async()=>{
    if(!navigator.clipboard?.readText)throw new Error('无法直接读取剪贴板，请长按输入框手动粘贴');
    let text;try{text=await navigator.clipboard.readText();}catch{throw new Error('无法直接读取剪贴板，请长按输入框手动粘贴');}
    $('codeInput').value=text;stateText='已粘贴剪贴板内容，请点击“确认导入”';paint();
  });
  $('codeCopy').onclick=handle(async()=>{
    const text=$('codeInput').value;
    if(!text)throw new Error('输入框内没有可复制的内容');
    try {
      if(!navigator.clipboard?.writeText)throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      stateText='已复制当前存档码（'+text.length+' 字符）';log(stateText);paint();
    } catch {
      $('codeInput').focus();$('codeInput').select();
      throw new Error('无法自动写入剪贴板，已为你选中内容，请手动复制');
    }
  });
  $('codeApply').onclick=handle(async()=>{const text=await decodeSaveCode($('codeInput').value);await restore(text);});
  $('codeClose').onclick=closeCodeBox;
  $('rollback').onclick=handle(async()=>{const raw=localStorage.getItem(ROLLBACK);if(!raw)throw new Error('没有导入前备份');await restore(raw);});
  $('cloudUp').onclick=handle(async()=>{
    openSettings();$('cloudSettings').open=true;
    const {url}=getCloud();
    if(!confirm('将游戏存档上传到你设置的地址，并覆盖该文件：\n'+url.origin+url.pathname+'\n\n继续备份？'))return;
    await withMaintenance(async()=>{
      const body=backupText();await cloudRequest('PUT',body);
      const received=await cloudRequest('GET');
      if(JSON.stringify(parseBackup(received))!==JSON.stringify(parseBackup(body)))throw new Error('上传后回读不一致，备份未确认');
      stateText='云备份成功，已回读校验';log(stateText);paint();
    });
  });
  $('cloudDown').onclick=handle(async()=>{
    openSettings();$('cloudSettings').open=true;getCloud();
    pause('正在读取云存档');const text=await cloudRequest('GET');await restore(text);
  });
  $('diagnose').onclick=()=>{
    const ok=game.ready();stateText=ok?'接口检测通过':'未识别当前游戏接口';log(stateText);paint();
    alert(bootReport()+`\n\n脚本 v${VERSION}\n游戏接口：${ok?'通过':'失败，请刷新或更新脚本'}\n多标签互斥：${navigator.locks?'支持':'不支持'}\n屏幕唤醒：${navigator.wakeLock?'支持（需用户许可）':'不支持'}\n页面：${document.hidden?'后台':'前台'}\n${stale?'其他标签页改过存档，必须刷新':'存档未检测到跨标签变化'}\n\n后台持续运行仍由 Android / Edge 决定。`);
  };
  function clampPosition() {
    const rect=host.getBoundingClientRect();
    const x=Math.max(8,Math.min(rect.left,innerWidth-rect.width-8));
    const y=Math.max(8,Math.min(rect.top,innerHeight-rect.height-8));
    host.style.left=x+'px';host.style.right='auto';host.style.top=y+'px';
  }
  let drag=null;
  root.querySelector('header').addEventListener('pointerdown',e=>{
    if(e.target.closest('button'))return;const r=host.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top};e.currentTarget.setPointerCapture(e.pointerId);
  });
  root.querySelector('header').addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;host.style.left=(e.clientX-drag.x)+'px';host.style.top=(e.clientY-drag.y)+'px';host.style.right='auto';clampPosition();
  });
  for(const type of ['pointerup','pointercancel'])root.querySelector('header').addEventListener(type,()=>{drag=null;});
  addEventListener('resize',clampPosition);
  document.addEventListener('pointerdown',e=>{if(!e.composedPath().includes(host))manualUntil=performance.now()+3000;},true);
  document.addEventListener('visibilitychange',()=>{lastProgress=performance.now();wakeFailed=false;updateWake();tick();});
  addEventListener('storage',e=>{
    if(e.key===STORE_KEY || e.key===null){stale=true;pause('其他标签页修改了存档；请刷新本页再继续');}
  });
  addEventListener('pagehide',()=>{pause('页面已离开');clearTimeout(timer);});
  addEventListener('pageshow',e=>{if(e.persisted){lastProgress=performance.now();tick();}});
  boot.show=()=>{
    if(!host.isConnected)(document.body||document.documentElement).appendChild(host);
    host.style.setProperty('display','block','important');host.style.setProperty('visibility','visible','important');
    host.style.setProperty('opacity','1','important');
    host.style.left='8px';host.style.right='auto';host.style.top='70px';
    root.querySelector('.panel').hidden=false;$('bubble').hidden=true;
    clampPosition();paint();
  };
  boot.stage='面板已创建';
  clampPosition();tick();
  }
})();

// END 100bcards Edge compatible v1.3.0 - 请确认复制到这一行
