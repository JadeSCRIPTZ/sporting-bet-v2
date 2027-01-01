/* Sporting BET v3 — app.js */
(() => {
  'use strict';

  // ── Config ──────────────────────────────────────────────────────────────────
  const TYPES = [
    ["safe",      "Sigur",       "Risc scazut"],
    ["balanced",  "Echilibrat",  "Raport optim"],
    ["ambitious", "Ambitios",    "Cota mare"],
  ];
  const ST = { won:"Castigat", lost:"Pierdut", void:"Anulat", pending:"In asteptare" };
  const LG = {
    "eng.1":"Premier League","esp.1":"La Liga","ita.1":"Serie A","ger.1":"Bundesliga",
    "fra.1":"Ligue 1","ned.1":"Eredivisie","por.1":"Liga Portugal","rou.1":"SuperLiga",
    "tur.1":"Super Lig","sco.1":"Scottish Premiership","bel.1":"Pro League",
    "uefa.champions":"Champions League","uefa.europa":"Europa League",
    "uefa.europa.conf":"Conference League","eng.2":"Championship",
  };

  // ── AI Providers (100% gratuit, fara cheie) ──────────────────────────────────
  const AI_PROVIDERS = {
    "pollinations-fast": {
      label: "Pollinations Fast (openai-fast)",
      call: async (prompt) => {
        const r = await fetch("https://text.pollinations.ai/openai", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({
            model:"openai-fast",
            messages:[
              {role:"system", content:SYS},
              {role:"user",   content:prompt},
            ],
            temperature:0.3, jsonMode:true,
          }),
        });
        if (!r.ok) throw new Error("Pollinations Fast HTTP " + r.status);
        const j = await r.json();
        return { data: xj(j.choices?.[0]?.message?.content || ""), model: "Pollinations Fast (" + (j.model||"openai-fast") + ")" };
      },
    },
    "pollinations-deep": {
      label: "Pollinations Deep (openai)",
      call: async (prompt) => {
        const r = await fetch("https://text.pollinations.ai/openai", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({
            model:"openai",
            messages:[
              {role:"system", content:SYS},
              {role:"user",   content:prompt},
            ],
            temperature:0.3, jsonMode:true,
          }),
        });
        if (!r.ok) throw new Error("Pollinations Deep HTTP " + r.status);
        const j = await r.json();
        return { data: xj(j.choices?.[0]?.message?.content || ""), model: "Pollinations Deep (" + (j.model||"openai") + ")" };
      },
    },
    "mistral": {
      label: "Mistral Le Chat (gratuit)",
      call: async (prompt) => {
        const r = await fetch("https://api.mistral.ai/v1/chat/completions", {
          method:"POST", headers:{"Content-Type":"application/json", "Authorization":"Bearer "},
          body: JSON.stringify({
            model:"mistral-small-latest",
            messages:[
              {role:"system", content:SYS},
              {role:"user",   content:prompt},
            ],
            temperature:0.3, response_format:{type:"json_object"},
          }),
        });
        // Mistral needs key — fallback to Pollinations if 401
        if (r.status === 401 || r.status === 403) {
          const r2 = await fetch("https://text.pollinations.ai/openai", {
            method:"POST", headers:{"Content-Type":"application/json"},
            body: JSON.stringify({
              model:"mistral",
              messages:[{role:"system",content:SYS},{role:"user",content:prompt}],
              temperature:0.3, jsonMode:true,
            }),
          });
          if (!r2.ok) throw new Error("Mistral via Pollinations HTTP " + r2.status);
          const j = await r2.json();
          return { data: xj(j.choices?.[0]?.message?.content || ""), model: "Mistral via Pollinations" };
        }
        if (!r.ok) throw new Error("Mistral HTTP " + r.status);
        const j = await r.json();
        return { data: xj(j.choices?.[0]?.message?.content || ""), model: "Mistral " + (j.model||"small") };
      },
    },
    "together-llama": {
      label: "Llama 3 gratuit (via Pollinations)",
      call: async (prompt) => {
        const r = await fetch("https://text.pollinations.ai/openai", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({
            model:"llama",
            messages:[{role:"system",content:SYS},{role:"user",content:prompt}],
            temperature:0.3, jsonMode:true,
          }),
        });
        if (!r.ok) throw new Error("Llama via Pollinations HTTP " + r.status);
        const j = await r.json();
        return { data: xj(j.choices?.[0]?.message?.content || ""), model: "Llama 3 (" + (j.model||"llama") + ")" };
      },
    },
    "deepseek": {
      label: "DeepSeek (via Pollinations)",
      call: async (prompt) => {
        const r = await fetch("https://text.pollinations.ai/openai", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({
            model:"deepseek",
            messages:[{role:"system",content:SYS},{role:"user",content:prompt}],
            temperature:0.3, jsonMode:true,
          }),
        });
        if (!r.ok) throw new Error("DeepSeek via Pollinations HTTP " + r.status);
        const j = await r.json();
        return { data: xj(j.choices?.[0]?.message?.content || ""), model: "DeepSeek (" + (j.model||"deepseek") + ")" };
      },
    },
  };

  const SYS = "Esti analist de fotbal profesionist. Raspunzi DOAR cu JSON valid, in limba romana, fara markdown si fara text in afara obiectului JSON. Folosesti STRICT meciurile, formele si cotele primite. Esti realist despre incertitudine.";

  const xj = (txt) => {
    const c = (txt||"").replace(/```(?:json)?/gi,"").trim();
    const s = c.indexOf("{"), e = c.lastIndexOf("}");
    if (s<0||e<=s) throw new Error("Fara JSON valid in raspuns.");
    return JSON.parse(c.slice(s,e+1));
  };

  // ── Helpers ──────────────────────────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    kids.forEach(k => { if (k!=null && k!=="") n.append(k); });
    return n;
  };
  const RO_TZ = {timeZone:"Europe/Bucharest"};
  const roDate = (d=new Date()) => d.toLocaleDateString("sv-SE", RO_TZ);
  const roTime = (d=new Date()) => d.toLocaleTimeString("sv-SE", {...RO_TZ, hour:"2-digit", minute:"2-digit"});
  const fmtDate = (iso, opts) => {
    const [y,m,d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("ro-RO", opts).format(new Date(y,m-1,d));
  };
  const cap = s => s ? s.charAt(0).toUpperCase()+s.slice(1) : "";
  const initials = name => (name||"FC").split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join("").toUpperCase();

  const today = roDate();
  let days=[], fixtures=[], idx=0, activeTier="all", stake=50, customSlip=[];
  let selectedAI = "pollinations-fast";

  try { customSlip = JSON.parse(localStorage.getItem("sb_custom")||"[]"); if(!Array.isArray(customSlip)) customSlip=[]; } catch {}

  // ── Clock ──────────────────────────────────────────────────────────────────
  const tickClock = () => { const n=$("ro-clock"); if(n) n.textContent=roTime()+" RO"; };
  tickClock(); setInterval(tickClock, 30000);

  // ── Toast ─────────────────────────────────────────────────────────────────
  let toastTimer=null;
  const toast = msg => {
    const t=$("toast"); t.textContent=msg; t.hidden=false;
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>{t.hidden=true;},2400);
  };

  // ── Logo / Form helpers ──────────────────────────────────────────────────
  const mkLogo = (url, name, cls="t-logo") => {
    if (!url) return el("span","t-fallback",initials(name));
    const img = document.createElement("img");
    img.src=url; img.alt=""; img.loading="lazy"; img.className=cls;
    img.onerror = ()=>img.replaceWith(el("span","t-fallback",initials(name)));
    return img;
  };
  const mkForm = str => {
    if (!str) return null;
    const w=el("span","form-row");
    str.toUpperCase().slice(-5).split("").forEach(ch=>{
      if(!["W","D","L"].includes(ch)) return;
      const d=el("span","fd "+ch,{W:"V",D:"E",L:"I"}[ch]);
      d.title={W:"Victorie",D:"Egal",L:"Infrangere"}[ch];
      w.append(d);
    });
    return w.childElementCount ? w : null;
  };
  const splitTeams = s => {
    if (s.home && s.away) return [s.home,s.away];
    const p=(s.match||"").split(" - ");
    return p.length>=2 ? [p[0],p.slice(1).join(" - ")] : [s.match||"Meci",""];
  };
  const slipText = (t, dayDate) => [
    `SPORTING BET -- Bilet ${t.name} (${dayDate})`,
    ...t.selections.map((s,i)=>`${i+1}. ${s.match} [${s.kickoff}] -- ${s.market}: ${s.pick} @ ${s.odds.toFixed(2)}`),
    `Cota totala: ${t.total_odds.toFixed(2)} | Prob: ${t.probability}% | Castig (${stake} RON): ${(t.total_odds*stake).toFixed(2)} RON`,
  ].join("\n");

  // ── AI selector chips ─────────────────────────────────────────────────────
  document.querySelectorAll(".ai-chip").forEach(btn => {
    btn.addEventListener("click", ()=>{
      document.querySelectorAll(".ai-chip").forEach(b=>b.classList.remove("active"));
      btn.classList.add("active");
      selectedAI = btn.dataset.ai;
    });
  });

  // ── Nav tabs ──────────────────────────────────────────────────────────────
  const switchView = view => {
    document.querySelectorAll(".nav-pill").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
    document.querySelectorAll(".view").forEach(v=>{
      const on=v.id==="view-"+view;
      v.hidden=!on; v.classList.toggle("active",on);
    });
    if(view!=="matches") $("builder").classList.add("is-collapsed");
    if(view==="matches") renderMatches();
    if(view==="history") renderHistory();
  };
  document.querySelectorAll(".nav-pill").forEach(b=>b.addEventListener("click",()=>switchView(b.dataset.view)));
  $("brand-home").addEventListener("click",e=>{e.preventDefault();switchView("tickets");idx=0;renderDay();scrollTo({top:0,behavior:"smooth"});});

  // ── Generator panel toggle ──────────────────────────────────────────────
  const toggleGen = open => {
    const p=$("gen-panel");
    const next = open!==undefined ? open : p.hidden;
    p.hidden=!next;
    $("toggle-gen").setAttribute("aria-expanded",String(next));
  };
  $("toggle-gen").addEventListener("click",()=>toggleGen());
  document.addEventListener("keydown",e=>{if(e.key==="Escape") toggleGen(false);});

  // ── Stakes & filters ─────────────────────────────────────────────────────
  document.querySelectorAll(".stake-pill").forEach(p=>{
    p.addEventListener("click",()=>{
      stake=Number(p.dataset.stake)||50;
      document.querySelectorAll(".stake-pill").forEach(x=>x.classList.toggle("active",x===p));
      renderDay();
    });
  });
  document.querySelectorAll(".tier-pill").forEach(p=>{
    p.addEventListener("click",()=>{
      activeTier=p.dataset.tier;
      document.querySelectorAll(".tier-pill").forEach(x=>x.classList.toggle("active",x===p));
      renderDay();
    });
  });

  // ── Day navigation ────────────────────────────────────────────────────────
  $("prev-day").addEventListener("click",()=>{ if(idx<days.length-1){idx++;renderDay();} });
  $("next-day").addEventListener("click",()=>{ if(idx>0){idx--;renderDay();} });

  // ── Render slip card ──────────────────────────────────────────────────────
  const renderSlip = (t, i, dayDate) => {
    const sw = el("article","slip-wrap"); sw.style.setProperty("--i",i);
    const s  = el("div","slip"); s.dataset.tier=t.id;
    const meta = TYPES.find(x=>x[0]===t.id)||["","",t.name];

    s.append(el("div","slip-stripe"));
    const hdr = el("div","slip-hdr");
    const left = el("div","");
    left.append(el("div","slip-kicker",`${meta[2]} · ${t.selections.length} selectii`));
    left.append(el("h3","slip-name",t.name));
    hdr.append(left, el("span","stamp "+t.status, ST[t.status]||t.status));
    s.append(hdr);
    if(t.summary) s.append(el("p","slip-summary",t.summary));

    const ul=el("ul","sel-list");
    t.selections.forEach(x=>{
      const [home,away]=splitTeams(x);
      const isTmr = x.match_date && x.match_date>dayDate;

      const timeEl=el("span","",x.kickoff||"");
      if(isTmr) timeEl.append(el("span","tag-tmr","Maine"));

      const teams=el("div","teams-block");
      const r1=el("div","team-row", el("div","team-id",mkLogo(x.home_logo,home),el("span","t-name",home)));
      const f1=mkForm(x.home_form); if(f1) r1.append(f1);
      teams.append(r1);
      if(away){
        const r2=el("div","team-row", el("div","team-id",mkLogo(x.away_logo,away),el("span","t-name",away)));
        const f2=mkForm(x.away_form); if(f2) r2.append(f2);
        teams.append(r2);
      }

      const pickBox=el("div","pick-box");
      const pInfo=el("div","pick-info");
      pInfo.append(el("span","pick-market",x.market||"Pariu"),el("span","pick-value",x.pick));
      const pRight=el("div","pick-right");
      pRight.append(
        el("span","odds-badge "+(x.odds_estimated?"est":"real"), x.odds_estimated?"~EST":"REAL"),
        el("span","pick-odds",x.odds.toFixed(2))
      );
      pickBox.append(pInfo,pRight);

      const bar=el("div","conf-bar",el("i")); bar.firstChild.style.setProperty("--w",`${Math.max(5,Math.min(100,x.confidence||0))}%`);
      const confRow=el("div","conf-row",bar,el("span","conf-txt",`Incredere ${x.confidence}%`));

      const li=el("li","sel-item",
        el("div","sel-meta",timeEl,el("span","",x.league||"")),
        teams, pickBox, confRow
      );
      if(x.reasoning||x.venue){
        const det=el("details","sel-analysis",el("summary","","Analiza AI"));
        if(x.reasoning) det.append(el("p","",x.reasoning));
        const extras=[x.venue?`Stadion: ${x.venue}`:"", x.home_record&&x.away_record?`Bilant: ${x.home_record} vs ${x.away_record}`:""].filter(Boolean);
        if(extras.length) det.append(el("p","",extras.join(" · ")));
        li.append(det);
      }
      if(x.result&&x.result!=="pending"){
        li.append(el("span","sel-result "+x.result,`${ST[x.result]}${x.score?" · "+x.score:""}`));
      }
      ul.append(li);
    });

    const payout = stake*t.total_odds;
    const foot=el("div","slip-foot");
    foot.append(
      el("div","foot-top",
        el("div","foot-label","Cota totala",el("small","",`Prob. estimata: ${t.probability}%`)),
        el("div","foot-odds",t.total_odds.toFixed(2))
      ),
      el("div","foot-bot",
        el("div","foot-payout",`Castig (${stake} RON)`,el("strong","",`${payout.toFixed(0)} RON`)),
        (() => {
          const b=el("button","btn-copy","Copiaza bilet");
          b.addEventListener("click",async()=>{
            try { await navigator.clipboard.writeText(slipText(t,dayDate)); toast("Bilet "+t.name+" copiat!"); }
            catch { toast("Nu pot copia automat."); }
          });
          return b;
        })()
      )
    );
    s.append(ul,foot);
    sw.append(s);
    return sw;
  };

  // ── Render day ────────────────────────────────────────────────────────────
  const renderDay = () => {
    const d=days[idx];
    if(!d){
      $("day-title").textContent="Fara bilete";
      $("banner").hidden=false;
      $("banner").textContent="Apasa Genereaza acum pentru biletele de azi.";
      $("slips").replaceChildren(); return;
    }
    $("day-title").textContent=cap(fmtDate(d.date,{weekday:"long",day:"numeric",month:"long"}))+(d.date===today?" · Azi":"");
    $("prev-day").disabled=idx>=days.length-1;
    $("next-day").disabled=idx<=0;

    const meta=$("model-meta"); meta.replaceChildren();
    if(d.model){
      const short=d.model.includes(" (")?d.model.split(" (")[0]:d.model;
      const b=el("span","",`Generat cu ${short}`); b.title=d.model; meta.append(b);
    }

    const ban=$("banner");
    let msg="";
    if(d.local) msg="Bilet generat in browser (nu e salvat in repo).";
    else if(d.demo) msg="Date demo.";
    else if(idx===0&&d.date<today) msg="Biletele de azi nu sunt inca generate. Apasa Genereaza acum (gratuit!) sau vezi ultima zi.";
    else if(!d.tickets||!d.tickets.length) msg=d.note||"Fara meciuri disponibile azi.";
    else if(d.note) msg=d.note;
    ban.hidden=!msg; ban.textContent=msg;

    const list=(d.tickets||[]).filter(t=>activeTier==="all"||t.id===activeTier);
    $("slips").replaceChildren(...list.map((t,i)=>renderSlip(t,i,d.date)));

    const src=$("sources"); src.replaceChildren();
    const valid=(d.sources||[]).filter(s=>s&&s.url).slice(0,6);
    if(valid.length){
      src.hidden=false;
      src.append(el("span","","Surse: "));
      valid.forEach((s,i)=>{
        const a=el("a","",s.title||s.url); a.href=s.url; a.target="_blank"; a.rel="noopener noreferrer";
        src.append(i?", ":"",a);
      });
    } else src.hidden=true;
  };

  // ── Custom slip builder ───────────────────────────────────────────────────
  const saveSlip = () => { try{localStorage.setItem("sb_custom",JSON.stringify(customSlip));}catch{} };
  const renderBuilder = () => {
    const box=$("builder");
    if(!customSlip.length){box.hidden=true;return;}
    box.hidden=false;
    $("builder-count").textContent=String(customSlip.length);
    const total=customSlip.reduce((a,x)=>a*x.odds,1);
    $("builder-odds-head").textContent=total.toFixed(2);
    const stVal=Math.max(1,parseFloat($("builder-stake-input").value)||50);
    $("builder-return-val").textContent=`${(total*stVal).toFixed(0)} RON`;
    $("builder-list").replaceChildren(...customSlip.map((x,i)=>{
      const rm=el("button","builder-rm","x"); rm.title="Elimina";
      rm.addEventListener("click",()=>{customSlip.splice(i,1);saveSlip();renderBuilder();renderMatches();});
      return el("li","builder-entry",
        el("div","",el("strong","",x.match),el("small","",`${x.market}: ${x.pick} @ ${x.odds.toFixed(2)}`)),
        rm
      );
    }));
  };
  $("builder-toggle").addEventListener("click",()=>$("builder").classList.toggle("is-collapsed"));
  $("builder-stake-input").addEventListener("input",renderBuilder);
  $("builder-clear").addEventListener("click",()=>{customSlip=[];saveSlip();renderBuilder();renderMatches();});
  $("builder-copy").addEventListener("click",async()=>{
    const total=customSlip.reduce((a,x)=>a*x.odds,1);
    const stVal=Math.max(1,parseFloat($("builder-stake-input").value)||50);
    const text=[
      `SPORTING BET -- Biletul meu (${today})`,
      ...customSlip.map((x,i)=>`${i+1}. ${x.match} -- ${x.market}: ${x.pick} @ ${x.odds.toFixed(2)}`),
      `Cota totala: ${total.toFixed(2)} | Castig (${stVal} RON): ${(total*stVal).toFixed(0)} RON`,
    ].join("\n");
    try{await navigator.clipboard.writeText(text);toast("Bilet personal copiat!");}
    catch{toast("Nu pot copia automat.");}
  });

  const togglePick=(m,market,pick,odds)=>{
    const key=`${m.match}|${m.match_date}`;
    const ei=customSlip.findIndex(x=>x.key===key);
    if(ei!==-1&&customSlip[ei].pick===pick&&customSlip[ei].market===market){customSlip.splice(ei,1);}
    else{const e={key,match:m.match,market,pick,odds};if(ei!==-1)customSlip[ei]=e;else customSlip.push(e);}
    saveSlip();renderBuilder();renderMatches();
  };

  // ── Render matches ────────────────────────────────────────────────────────
  const renderMatches = () => {
    const q=($("match-search").value||"").trim().toLowerCase();
    const lg=$("league-filter").value||"all";
    const sel=$("league-filter");
    if(sel.options.length<=1&&fixtures.length){
      [...new Set(fixtures.map(m=>m.league))].sort().forEach(l=>{
        const o=document.createElement("option"); o.value=l; o.textContent=l; sel.append(o);
      });
    }
    const filtered=fixtures.filter(m=>{
      if(lg!=="all"&&m.league!==lg) return false;
      if(q&&!`${m.match} ${m.league}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const container=$("matches-list");
    if(!filtered.length){
      container.replaceChildren(el("div","notice-bar",fixtures.length?"Niciun meci corespunde filtrului.":"Nu sunt meciuri inca. Incearca mai tarziu sau apasa Genereaza."));
      return;
    }
    const grouped=new Map();
    filtered.forEach(m=>{if(!grouped.has(m.league))grouped.set(m.league,[]);grouped.get(m.league).push(m);});
    container.replaceChildren(...[...grouped.entries()].map(([league,items])=>{
      const block=el("div","league-block",
        el("div","league-hdr",league,el("span","",`${items.length} ${items.length===1?"meci":"meciuri"}`))
      );
      items.forEach(m=>{
        const isTmr=m.match_date&&m.match_date>today;
        const timeCol=el("div","match-time",m.kickoff,el("small","",isTmr?"Maine":"Azi"));
        const teamsCol=el("div","match-teams",
          el("div","mt-ln",mkLogo(m.home_logo,m.home),el("span","",m.home),m.home_record?el("span","mt-rec",m.home_record):""),
          el("div","mt-ln",mkLogo(m.away_logo,m.away),el("span","",m.away),m.away_record?el("span","mt-rec",m.away_record):"")
        );
        const o=m.odds||{};
        const opts=[
          ["1X2","1",o["1"],"1"],["1X2","X",o["X"],"X"],["1X2","2",o["2"],"2"],
          ["Goluri","Peste 2.5",o["O2.5"],"O2.5"],["Goluri","Sub 2.5",o["U2.5"],"U2.5"],
        ].filter(x=>typeof x[2]==="number");
        let oddsCol;
        if(opts.length){
          oddsCol=el("div","odds-grid",...opts.map(([mkt,pk,val,short])=>{
            const picked=customSlip.some(c=>c.key===`${m.match}|${m.match_date}`&&c.pick===pk&&c.market===mkt);
            const btn=el("button","odd-btn"+(picked?" is-picked":""),el("span","",short),el("b","",val.toFixed(2)));
            btn.addEventListener("click",()=>togglePick(m,mkt,pk,val));
            return btn;
          }));
        } else oddsCol=el("div","no-odds","Cote indisponibile");
        block.append(el("div","match-row",timeCol,teamsCol,oddsCol));
      });
      return block;
    }));
  };
  $("match-search").addEventListener("input",renderMatches);
  $("league-filter").addEventListener("change",renderMatches);

  // ── Render history ────────────────────────────────────────────────────────
  const renderHistory = () => {
    const real=days.filter(d=>!d.demo&&!d.local);
    const all=real.flatMap(d=>d.tickets||[]);
    const done=all.filter(t=>t.status==="won"||t.status==="lost");
    const won=done.filter(t=>t.status==="won").length;
    const kpi=(v,l,s,acc=false)=>el("div","kpi-card",el("div","kpi-val"+(acc?" accent":""),v),el("div","kpi-label",l),el("div","kpi-sub",s));
    $("stats").replaceChildren(
      kpi(done.length?`${Math.round(100*won/done.length)}%`:"-","Rata globala",`${won} din ${done.length} bilete verificate`,done.length>0),
      kpi(String(all.filter(t=>t.status==="pending").length),"In asteptare","Verificare automata ESPN"),
      ...TYPES.map(([id,name])=>{
        const a=done.filter(t=>t.id===id);
        const w=a.filter(t=>t.status==="won").length;
        return kpi(a.length?`${Math.round(100*w/a.length)}%`:"-",name,`${w}/${a.length}`);
      })
    );
    $("win-chart").replaceChildren(...TYPES.map(([id,name])=>{
      const a=done.filter(t=>t.id===id);
      const w=a.filter(t=>t.status==="won").length;
      const pct=a.length?Math.round(100*w/a.length):0;
      const fill=el("div","bar-fill "+id); fill.style.width=`${pct}%`;
      return el("div","bar-row",el("span","bar-name",name),el("div","bar-track",fill),el("span","bar-val",a.length?`${pct}% (${w}/${a.length})`:"fara date"));
    }));
    $("days").replaceChildren(...real.map(d=>{
      const chips=d.tickets&&d.tickets.length
        ?d.tickets.map(t=>el("span","hist-chip "+t.status,`${t.name} ${t.total_odds.toFixed(2)} · ${ST[t.status]}`))
        :[el("span","hist-chip",d.note||"Fara bilete")];
      const row=el("button","day-item",
        el("span","day-item-date",cap(fmtDate(d.date,{weekday:"short",day:"numeric",month:"short",year:"numeric"}))),
        el("div","day-chips",...chips),
        el("span","day-open","Deschide >")
      );
      row.addEventListener("click",()=>{idx=days.indexOf(d);switchView("tickets");renderDay();scrollTo({top:0,behavior:"smooth"});});
      return row;
    }));
  };

  // ── ESPN fetch ────────────────────────────────────────────────────────────
  const am2dec = raw => {
    if(raw==null) return null;
    const s=String(raw).trim().toUpperCase();
    if(s==="EVEN"||s==="EV") return 2.0;
    const v=parseFloat(s.replace("+",""));
    if(!v||isNaN(v)) return null;
    const dec=v>0?v/100+1:100/Math.abs(v)+1;
    return dec>=1.01&&dec<=100?Math.round(dec*100)/100:null;
  };
  const fetchESPN = async () => {
    const now=new Date(), tmr=new Date(now.getTime()+86400000);
    const grab=async dStr=>(await Promise.all(Object.entries(LG).map(async([code,name])=>{
      try{
        const r=await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=${dStr.replaceAll("-","")}`);
        if(!r.ok) return [];
        const j=await r.json();
        return (j.events||[]).flatMap(e=>{
          try{
            if(e.status?.type?.state!=="pre") return [];
            const comp=e.competitions[0], dt=new Date(e.date);
            if(dt<=now) return [];
            const hc=comp.competitors.find(x=>x.homeAway==="home");
            const ac=comp.competitors.find(x=>x.homeAway==="away");
            const oR=(comp.odds||[]).find(x=>x)||{};
            const odds={};
            const o1=am2dec(oR.moneyline?.home?.close?.odds||oR.moneyline?.home?.open?.odds);
            const ox=am2dec(oR.moneyline?.draw?.close?.odds||oR.moneyline?.draw?.open?.odds);
            const o2=am2dec(oR.moneyline?.away?.close?.odds||oR.moneyline?.away?.open?.odds);
            const ov=am2dec(oR.total?.over?.close?.odds||oR.total?.over?.open?.odds);
            const un=am2dec(oR.total?.under?.close?.odds||oR.total?.under?.open?.odds);
            if(o1)odds["1"]=o1; if(ox)odds["X"]=ox; if(o2)odds["2"]=o2;
            if(o1&&ox&&o2){
              const p1=1/o1,px=1/ox,p2=1/o2,s=p1+px+p2,mg=Math.max(1.03,Math.min(1.12,s));
              odds["1X"]=Math.round(Math.max(1.02,1/(((p1+px)/s)*mg))*100)/100;
              odds["X2"]=Math.round(Math.max(1.02,1/(((px+p2)/s)*mg))*100)/100;
              odds["12"]=Math.round(Math.max(1.02,1/(((p1+p2)/s)*mg))*100)/100;
            }
            if(ov)odds["O2.5"]=ov; if(un)odds["U2.5"]=un;
            return [{
              event_id:String(e.id||""),league_code:code,league:name,
              match_date:roDate(dt),kickoff:roTime(dt),
              match:`${hc.team.displayName} - ${ac.team.displayName}`,
              home:hc.team.displayName,away:ac.team.displayName,
              home_logo:hc.team.logo||"",away_logo:ac.team.logo||"",
              home_form:String(hc.form||"").slice(-5),away_form:String(ac.form||"").slice(-5),
              home_record:hc.records?.[0]?.summary||"",away_record:ac.records?.[0]?.summary||"",
              venue:comp.venue?.fullName||"",odds,
            }];
          }catch{return [];}
        });
      }catch{return [];}
    }))).flat();
    let rows=await grab(roDate(now)); let incTmr=false;
    if(rows.length<6){const m=await grab(roDate(tmr));if(m.length){rows=rows.concat(m);incTmr=true;}}
    return{rows:rows.slice(0,28),incTmr};
  };

  // ── Generate in browser ────────────────────────────────────────────────────
  $("btn-generate").addEventListener("click",async()=>{
    const prov=AI_PROVIDERS[selectedAI];
    if(!prov){$("gen-status").textContent="Selecteaza un furnizor AI.";return;}
    const btn=$("btn-generate"); btn.disabled=true;
    $("gen-status").textContent="1/2 Citesc meciurile si cotele reale ESPN...";
    try{
      const{rows,incTmr}=await fetchESPN();
      if(!rows.length) throw new Error("Nu am gasit meciuri viitoare in ligile urmarite.");
      fixtures=rows;
      $("match-count").hidden=false;
      $("match-count").textContent=String(rows.length);

      const fx=Object.fromEntries(rows.map((r,i)=>[`f${i+1}`,r]));
      const lst=Object.entries(fx).map(([id,v])=>{
        const op=["1","X","2","1X","X2","12","O2.5","U2.5"].filter(k=>v.odds[k]).map(k=>`${k}=${v.odds[k]}`).join(", ");
        return `${id} | ${v.match_date===today?"Azi":"Maine"} ${v.kickoff} | ${v.league} | ${v.match}${v.home_form?` | Forma: ${v.home_form}/${v.away_form}`:""}${op?` | Cote: ${op}`:""}`;
      }).join("\n");

      const prompt=`Azi este ${today}. Alege DOAR din aceste meciuri reale (id in "fixture"):\n${lst}\nCreeaza 3 bilete in romana: "safe" (2-3 selectii, cota ~2), "balanced" (3-4, ~5), "ambitious" (4-5, ~12).\nPiete: "1X2" (1/X/2), "Dubla sansa" (1X/X2/12), "Goluri" (Peste 2.5 / Sub 2.5), "Ambele marcheaza" (GG/NG).\nPreia cotele exacte daca sunt in lista. "reasoning" = 1-2 propozitii concrete in romana.\nFormat JSON: {"note":"...","tickets":[{"id":"safe","summary":"...","selections":[{"fixture":"f1","market":"Dubla sansa","pick":"1X","odds":1.3,"confidence":75,"reasoning":"..."}]}]}`;

      $("gen-status").textContent=`2/2 Analizez cu ${prov.label}... (~15-30 secunde)`;
      const{data,model}=await prov.call(prompt);

      const rawT=data.tickets;
      const listT=Array.isArray(rawT)?rawT.filter(x=>x&&typeof x==="object"):rawT&&typeof rawT==="object"?Object.entries(rawT).map(([k,v])=>({id:k,...(v||{})})):[];
      const names={safe:"Sigur",balanced:"Echilibrat",ambitious:"Ambitios"};
      const done={};
      listT.forEach(t=>{
        const tid=String(t.id||"").toLowerCase();
        if(!names[tid]||done[tid]) return;
        const sels=[];
        (Array.isArray(t.selections)?t.selections:[]).forEach(s=>{
          const f=fx[s?.fixture];
          const odds=Math.round(parseFloat(s?.odds)*100)/100;
          const conf=Math.max(15,Math.min(90,Math.round(parseFloat(s?.confidence||55))));
          if(f&&s.pick&&odds>=1.01&&!sels.some(x=>x.match===f.match)){
            sels.push({id:`${tid}-${sels.length+1}`,...f,
              market:String(s.market||"Pariu").slice(0,40),
              pick:String(s.pick).slice(0,60),
              odds,odds_estimated:!Object.values(f.odds||{}).some(v=>Math.abs(v-odds)<0.02),
              confidence:conf,reasoning:String(s.reasoning||"").slice(0,400),result:"pending",score:"",
            });
          }
        });
        if(sels.length){
          done[tid]={id:tid,name:names[tid],summary:String(t.summary||"").slice(0,240),selections:sels,
            total_odds:Math.round(sels.reduce((a,x)=>a*x.odds,1)*100)/100,
            probability:Math.round(sels.reduce((a,x)=>a*(x.confidence/100),1)*1000)/10,status:"pending",
          };
        }
      });
      const tickets=["safe","balanced","ambitious"].filter(k=>done[k]).map(k=>done[k]);
      if(!tickets.length) throw new Error("AI-ul nu a returnat bilete valide. Incearca din nou.");

      const newDay={date:today,generated_at:new Date().toISOString(),model,includes_tomorrow:incTmr,
        note:String(data.note||"").slice(0,320),tickets,
        sources:[{title:"ESPN Soccer API",url:"https://www.espn.com/soccer/scoreboard"}],local:true,
      };
      try{localStorage.setItem("sb_day",JSON.stringify(newDay));}catch{}
      days=[newDay,...days.filter(x=>x.date!==today)];
      idx=0; renderDay(); renderHistory(); renderMatches(); switchView("tickets");
      $("gen-status").textContent=`Gata! ${tickets.length} bilete cu ${model}.`;
      toggleGen(false);
      toast("Bilete noi generate!");
    }catch(e){
      $("gen-status").textContent="Eroare: "+e.message;
    }finally{
      btn.disabled=false;
    }
  });

  // ── Boot ──────────────────────────────────────────────────────────────────
  const boot=async()=>{
    try{
      const[dr,fr]=await Promise.all([
        fetch(`data/days.json?t=${Date.now()}`).then(r=>r.json()),
        fetch(`data/fixtures.json?t=${Date.now()}`).then(r=>r.ok?r.json():{matches:[]}).catch(()=>({matches:[]})),
      ]);
      days=dr.days||[];
      fixtures=fr.matches||[];
      if(fixtures.length){$("match-count").hidden=false;$("match-count").textContent=String(fixtures.length);}
      try{
        const l=JSON.parse(localStorage.getItem("sb_day")||"null");
        if(l&&l.date===today&&l.tickets?.length&&!days.find(d=>d.date===today&&d.tickets?.length)){
          days=[l,...days.filter(d=>d.date!==today)];
        }
      }catch{}
      renderDay(); renderHistory(); renderBuilder();
    }catch{
      $("day-title").textContent="Eroare incarcare";
      $("banner").hidden=false;
      $("banner").textContent="Nu am putut incarca datele. Reincarca pagina sau apasa Genereaza acum.";
    }
  };
  boot();
})();
