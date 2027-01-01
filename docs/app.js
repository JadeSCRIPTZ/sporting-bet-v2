/* Sporting BET v2 – app.js */
(() => {
  // ── Constants ──────────────────────────────────────────────────────────────
  const TYPES = [["safe","Sigur"],["balanced","Echilibrat"],["ambitious","Ambițios"]];
  const ST = { won:"Câștigat", lost:"Pierdut", void:"Anulat", pending:"În așteptare" };
  const $ = id => document.getElementById(id);
  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    kids.forEach(k => k != null && k !== "" && n.append(k));
    return n;
  };
  const fmt = (iso, o) => {
    const [y,m,d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("ro-RO", o).format(new Date(y,m-1,d));
  };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const RO = { timeZone:"Europe/Bucharest" };
  const ro = d => d.toLocaleDateString("sv-SE", RO);
  const hm = d => d.toLocaleTimeString("sv-SE", {...RO, hour:"2-digit", minute:"2-digit"});
  const today = ro(new Date());

  const LEAGUES = {
    "eng.1":"Premier League","esp.1":"La Liga","ita.1":"Serie A","ger.1":"Bundesliga",
    "fra.1":"Ligue 1","ned.1":"Eredivisie","por.1":"Liga Portugal","rou.1":"SuperLiga",
    "tur.1":"Süper Lig","sco.1":"Scottish Premiership","bel.1":"Pro League",
    "uefa.champions":"Champions League","uefa.europa":"Europa League",
    "uefa.europa.conf":"Conference League","eng.2":"Championship",
  };

  // ── State ──────────────────────────────────────────────────────────────────
  let days = [], dayIdx = 0, stake = 25, activeFilter = "all";
  let fixtures = {}, myPicks = {}; // myPicks: {fixtureKey: {market,pick,odds,match}}

  // ── Tabs ───────────────────────────────────────────────────────────────────
  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(b => { b.classList.remove("active"); b.setAttribute("aria-selected","false"); });
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active"); btn.setAttribute("aria-selected","true");
      $("panel-" + btn.dataset.tab).classList.add("active");
      if (btn.dataset.tab === "meciuri") renderFixtures();
      if (btn.dataset.tab === "istoric") renderHistoric();
      // hide my-slip bar when not on meciuri tab
      $("mySlipBar").hidden = btn.dataset.tab !== "meciuri" || Object.keys(myPicks).length === 0;
    });
  });

  // ── Stake ──────────────────────────────────────────────────────────────────
  document.querySelectorAll(".stake-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".stake-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      stake = parseInt(btn.dataset.stake);
      renderSlips();
    });
  });

  // ── Filter ─────────────────────────────────────────────────────────────────
  document.querySelectorAll(".filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeFilter = btn.dataset.filter;
      renderSlips();
    });
  });

  // ── Back button ────────────────────────────────────────────────────────────
  $("back").onclick = () => { dayIdx = 0; renderSlips(); };

  // ── Drawer ─────────────────────────────────────────────────────────────────
  const KEY_LINKS = {
    gemini: "https://aistudio.google.com/apikey",
    groq: "https://console.groq.com/keys",
    openrouter: "https://openrouter.ai/keys",
  };

  $("genOpen").onclick = () => { $("drawerOverlay").hidden = false; };
  $("genClose").onclick = () => { $("drawerOverlay").hidden = true; };
  $("drawerOverlay").addEventListener("click", e => { if (e.target === $("drawerOverlay")) $("drawerOverlay").hidden = true; });

  document.querySelectorAll("input[name=prov]").forEach(r => {
    r.addEventListener("change", () => {
      const prov = r.value;
      const keyRow = $("keyRow");
      keyRow.hidden = prov === "pollinations";
      if (KEY_LINKS[prov]) { $("keyLink").href = KEY_LINKS[prov]; $("keyLink").textContent = "Obține cheie gratuită ↗"; }
      // restore saved key
      if (prov !== "pollinations") {
        try { $("apiKey").value = localStorage.getItem("sb_key_" + prov) || ""; } catch {}
      }
    });
  });

  $("genGo").onclick = async () => {
    const prov = document.querySelector("input[name=prov]:checked").value;
    const key = prov === "pollinations" ? "" : $("apiKey").value.trim();
    const st = $("genStatus");
    if (prov !== "pollinations" && !key) { st.textContent = "Introdu cheia API."; return; }
    $("genGo").disabled = true;
    st.textContent = "Caut meciurile și generez biletele (~1 minut)…";
    try {
      const d = await generateInBrowser(prov, key);
      try {
        if (key) localStorage.setItem("sb_key_" + prov, key);
        localStorage.setItem("sb_day", JSON.stringify(d));
      } catch {}
      days = [d, ...days.filter(x => x.date !== d.date)];
      dayIdx = 0; renderSlips(); renderHistoric();
      st.textContent = "✓ Gata!";
      $("drawerOverlay").hidden = true;
    } catch (e) { st.textContent = "Eroare: " + e.message; }
    $("genGo").disabled = false;
  };

  // ── Slip rendering ──────────────────────────────────────────────────────────
  const formEl = (letters) => {
    if (!letters || !letters.length) return null;
    const row = el("div","form");
    letters.forEach(l => { const s = el("span", l, l); row.append(s); });
    return row;
  };

  const slip = (t, i) => {
    const sw = el("article","sw");
    const s = el("div","slip"); s.style.setProperty("--i", i);

    // header
    const chi = el("span","chip " + t.status, ST[t.status]);
    s.append(el("div","sh", el("h3","sn",t.name), chi));
    s.append(el("p","sum",t.summary));

    const ul = el("ul");
    t.selections.forEach(x => {
      const li = el("li","sel");
      // logos + match name
      const head = el("div","sel-head");
      if (x.home_logo) { const img = document.createElement("img"); img.src = x.home_logo; img.className = "team-logo"; img.alt = ""; img.loading = "lazy"; head.append(img); }
      head.append(el("span","m",x.match));
      if (x.away_logo) { const img = document.createElement("img"); img.src = x.away_logo; img.className = "team-logo"; img.alt = ""; img.loading = "lazy"; head.append(img); }
      li.append(head);
      li.append(el("div","meta", el("span","",x.kickoff), el("span","",x.league)));

      // form
      const formRow = el("div","",);
      if (x.home_form && x.home_form.length) { formRow.append(formEl(x.home_form)); }

      li.append(el("div","pick",
        el("span","pick-label",(x.market ? x.market + ": " : "") + x.pick),
        el("span","odds",(x.odds_estimated?"~":"") + x.odds.toFixed(2))
      ));

      const bar = el("div","bar",el("i")); bar.firstChild.style.setProperty("--w", x.confidence+"%");
      li.append(bar);

      if (x.home_form?.length || x.away_form?.length) {
        const fr = el("div",""); 
        if (x.home_form?.length) { const f = formEl(x.home_form); f && fr.append(f); }
        if (x.away_form?.length) { const f = formEl(x.away_form); f && fr.append(f); }
        li.append(fr);
      }

      li.append(el("details","",
        el("summary","","Analiză"),
        el("p","",x.reasoning),
        el("p","","Încredere model: " + x.confidence + "%")
      ));
      if (x.result !== "pending") {
        li.append(el("p","res " + x.result, ST[x.result] + (x.score ? ", scor " + x.score : "")));
      }
      ul.append(li);
    });
    s.append(ul);

    // footer
    const payout = stake * t.total_odds;
    const footer = el("div","slip-footer");
    footer.append(
      el("div","", el("span","","Cotă totală"), el("small","","Est. câștig la " + stake + " RON"), el("b","",t.total_odds.toFixed(2))),
      el("div","payout", el("em","",payout.toFixed(0) + " RON"), el("small","","câștig estimat"))
    );
    s.append(footer);

    // copy button
    const copyBtn = el("button","btn-copy-slip","📋 Copiază bilet");
    copyBtn.onclick = () => {
      const text = t.name + " | cotă " + t.total_odds.toFixed(2) + "\n" +
        t.selections.map(x => `${x.match} – ${x.market}: ${x.pick} @ ${x.odds.toFixed(2)}`).join("\n");
      navigator.clipboard.writeText(text).then(() => { copyBtn.textContent = "✓ Copiat!"; setTimeout(() => { copyBtn.textContent = "📋 Copiază bilet"; }, 2000); });
    };
    s.append(copyBtn);
    sw.append(s); return sw;
  };

  const renderSlips = () => {
    const d = days[dayIdx];
    if (!d) return;
    $("day-title").textContent = cap(fmt(d.date, {weekday:"long",day:"numeric",month:"long"})) +
      (d.date === today ? ", biletele de azi" : "");
    const model = d.model || "AI";
    $("hero-sub").textContent = `Generat ${d.date === today ? "azi" : "pe " + d.date} · ${model}`;
    $("back").hidden = dayIdx === 0;

    const b = $("banner");
    const msg = d.local ? "Generat în browser, nu e salvat în repo." :
      d.demo ? "Date demo. Biletele reale apar după prima rulare din Actions." :
      dayIdx === 0 && d.date < today ? "Biletele de azi nu au fost generate încă. Mai jos e ultima zi disponibilă." :
      d.tickets.length ? "" : d.note || "Azi nu sunt bilete.";
    b.hidden = !msg; b.textContent = msg;

    let tickets = d.tickets;
    if (activeFilter !== "all") tickets = tickets.filter(t => t.id === activeFilter);
    $("slips").replaceChildren(...tickets.map(slip));

    const hosts = (d.sources||[]).slice(0,6).map(s => {
      const a = el("a","", s.title || "sursă"); a.href = s.url; a.target="_blank"; a.rel="noopener"; return a;
    });
    const src = $("sources"); src.replaceChildren();
    if (hosts.length) { src.append("Surse: "); hosts.forEach((a,i) => src.append(i?", ":"",a)); }
  };

  // ── Historic tab ─────────────────────────────────────────────────────────
  const renderHistoric = () => {
    const real = days.filter(d => !d.demo && !d.local);
    const all = real.flatMap(d => d.tickets);
    const done = all.filter(t => t.status === "won" || t.status === "lost");

    // KPIs
    const kpiData = [
      { label:"Toate", items: done },
      ...TYPES.map(([id,n]) => ({ label:n, items: done.filter(t => t.id===id) })),
    ];
    $("kpi").replaceChildren(...kpiData.map(({ label, items }) => {
      const w = items.filter(t => t.status==="won").length;
      const pct = items.length ? Math.round(100*w/items.length) : null;
      const kpi = el("div","kpi");
      kpi.append(
        el("b","", pct !== null ? pct+"%" : "—"),
        el("span","", `${label}: ${w}/${items.length}`)
      );
      return kpi;
    }));

    // Simple bar chart with canvas
    const canvas = $("winChart");
    const ctx = canvas.getContext("2d");
    const recent = real.slice(0,30).reverse();
    canvas.width = canvas.offsetWidth || 800;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if (recent.length) {
      const bw = canvas.width / recent.length;
      recent.forEach((d,i) => {
        const tickets = d.tickets.filter(t => t.status !== "pending");
        if (!tickets.length) return;
        const wins = tickets.filter(t => t.status==="won").length;
        const pct = wins / tickets.length;
        ctx.fillStyle = pct >= 0.5 ? "#1DB96E" : "#E8473F";
        const h = Math.max(4, pct * 140);
        ctx.fillRect(i*bw+2, 160-h, bw-4, h);
      });
    }

    // Journal
    $("days").replaceChildren(...real.map(d => {
      const r = el("button","day-row");
      r.append(
        el("span","",cap(fmt(d.date,{weekday:"short",day:"numeric",month:"short"}))),
        el("div","day-chips",
          ...d.tickets.map(t => el("span",t.status,`${t.name} ${t.total_odds.toFixed(2)}: ${ST[t.status].toLowerCase()}`))
        )
      );
      r.onclick = () => {
        dayIdx = days.indexOf(d);
        document.querySelectorAll(".tab").forEach(b => { b.classList.remove("active"); b.setAttribute("aria-selected","false"); });
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        document.querySelector('.tab[data-tab="bilete"]').classList.add("active");
        $("panel-bilete").classList.add("active");
        renderSlips();
        scrollTo({top:0,behavior:"smooth"});
      };
      return r;
    }));
  };

  // ── Fixtures tab ──────────────────────────────────────────────────────────
  const renderFixtures = () => {
    const q = ($("fixSearch").value || "").toLowerCase();
    const keys = Object.keys(fixtures).filter(k => {
      const f = fixtures[k];
      return !q || f.match.toLowerCase().includes(q) || f.league.toLowerCase().includes(q);
    });
    $("fixList").replaceChildren(...keys.map(k => fixCard(k, fixtures[k])));
  };

  const fixCard = (key, f) => {
    const card = el("div","fix-card" + (myPicks[key] ? " selected" : ""));
    card.dataset.key = key;
    // teams
    const teams = el("div","fix-teams");
    if (f.home_logo) { const img = document.createElement("img"); img.src=f.home_logo; img.className="fix-logo"; img.alt=""; img.loading="lazy"; teams.append(img); }
    const [h,a] = f.match.split(" - ");
    teams.append(el("span","",h), el("span","fix-vs","vs"), el("span","",a));
    if (f.away_logo) { const img = document.createElement("img"); img.src=f.away_logo; img.className="fix-logo"; img.alt=""; img.loading="lazy"; teams.append(img); }
    if (f.tag) teams.append(el("span","fix-tag",f.tag));
    card.append(teams);
    card.append(el("div","fix-meta", el("span","",f.kickoff), el("span","",f.league)));

    // odds chips
    const o = f.odds || {};
    const oddsRow = el("div","fix-odds-row");
    const chips = [
      o.home && ["1",o.home,"1X2"],
      o.draw && ["X",o.draw,"1X2"],
      o.away && ["2",o.away,"1X2"],
      o.over25 && ["O 2.5",o.over25,"Goluri"],
      o.under25 && ["U 2.5",o.under25,"Goluri"],
      o["1x"] && ["1X",o["1x"],"Dublă șansă"],
      o["x2"] && ["X2",o["x2"],"Dublă șansă"],
    ].filter(Boolean);

    chips.forEach(([pick, odds, market]) => {
      const picked = myPicks[key]?.pick === pick;
      const chip = el("button","odd-chip"+(picked?" picked":""), `${pick} ${parseFloat(odds).toFixed(2)}`);
      chip.addEventListener("click", e => {
        e.stopPropagation();
        if (myPicks[key]?.pick === pick) {
          delete myPicks[key];
        } else {
          myPicks[key] = { match:f.match, league:f.league, kickoff:f.kickoff, market, pick, odds:parseFloat(odds) };
        }
        updateMySlip();
        renderFixtures();
      });
      oddsRow.append(chip);
    });
    if (!chips.length) oddsRow.append(el("span","",el("em","","Cote indisponibile")));
    card.append(oddsRow);
    return card;
  };

  $("fixSearch").addEventListener("input", renderFixtures);

  // ── My slip bar ───────────────────────────────────────────────────────────
  const updateMySlip = () => {
    const picks = Object.values(myPicks);
    const bar = $("mySlipBar");
    bar.hidden = picks.length === 0 || !document.querySelector('.tab[data-tab="meciuri"]').classList.contains("active");
    $("mySlipCount").textContent = picks.length + " " + (picks.length === 1 ? "selecție" : "selecții");
    const totalOdds = picks.reduce((a,p) => a*p.odds, 1);
    $("mySlipOdds").textContent = picks.length ? totalOdds.toFixed(2) : "—";
  };

  $("mySlipClear").onclick = () => { myPicks = {}; updateMySlip(); renderFixtures(); };
  $("mySlipCopy").onclick = () => {
    const picks = Object.values(myPicks);
    if (!picks.length) return;
    const totalOdds = picks.reduce((a,p) => a*p.odds,1).toFixed(2);
    const text = "Biletul meu | cotă " + totalOdds + "\n" +
      picks.map(p => `${p.match} – ${p.market}: ${p.pick} @ ${p.odds.toFixed(2)}`).join("\n");
    navigator.clipboard.writeText(text).then(() => {
      $("mySlipCopy").textContent = "✓ Copiat!";
      setTimeout(() => { $("mySlipCopy").textContent = "Copiază"; }, 2000);
    });
  };

  // ── AI generation in browser ───────────────────────────────────────────────
  const fetchFixturesFromESPN = async () => {
    const now = new Date(), day = ro(now);
    let rows = {};
    let idx = 0;
    const fetchDay = async (dt, tag) => {
      const ds = ro(dt).replaceAll("-","");
      await Promise.all(Object.entries(LEAGUES).map(async ([code, name]) => {
        try {
          const r = await (await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=${ds}`)).json();
          for (const e of r.events || []) {
            try {
              const cp = e.competitions[0].competitors;
              const d = new Date(e.date);
              if (e.status.type.state !== "pre") continue;
              if (ro(dt) === today && d <= now) continue;
              idx++;
              const key = "f"+idx;
              rows[key] = {
                match: `${cp.find(x=>x.homeAway==="home").team.displayName} - ${cp.find(x=>x.homeAway==="away").team.displayName}`,
                league: name, kickoff: hm(d), date: ro(d), tag: tag||null,
                home_logo: "", away_logo: "", home_form: [], away_form: [],
                odds: {},
              };
            } catch {}
          }
        } catch {}
      }));
    };
    await fetchDay(now, null);
    if (Object.keys(rows).length < 6) {
      const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate()+1);
      await fetchDay(tomorrow, "Mâine");
    }
    return rows;
  };

  const callPollinations = async (prompt) => {
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai",
        messages: [
          { role:"system", content:"Ești analist de fotbal. Răspunzi DOAR cu JSON valid, în română. Ești sincer despre incertitudine și nu promiți câștiguri." },
          { role:"user", content: prompt },
        ],
        temperature: 0.3,
      }),
    });
    if (!res.ok) throw new Error("Pollinations HTTP " + res.status);
    const j = await res.json();
    const text = j.choices[0].message.content;
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("Nu a returnat JSON valid.");
    return [JSON.parse(m[0]), []];
  };

  const callGemini = async (prompt, key) => {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
      method:"POST",
      headers:{"Content-Type":"application/json","x-goog-api-key":key},
      body: JSON.stringify({
        systemInstruction:{parts:[{text:"Ești analist de fotbal. Răspunzi DOAR cu JSON valid, în română."}]},
        contents:[{role:"user",parts:[{text:prompt}]}],
        tools:[{google_search:{}}],
        generationConfig:{temperature:0.3},
      }),
    });
    if (!res.ok) throw new Error("Gemini HTTP " + res.status + ": " + (await res.text()).slice(0,120));
    const j = await res.json();
    const cand = (j.candidates||[{}])[0];
    const text = (cand.content?.parts||[]).map(p=>p.text||"").join("");
    const srcs = (cand.groundingMetadata?.groundingChunks||[]).filter(c=>c.web?.uri).map(c=>({title:c.web.title||"",url:c.web.uri}));
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("Gemini nu a returnat JSON valid.");
    return [JSON.parse(m[0]), srcs];
  };

  const callGroq = async (prompt, key) => {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method:"POST",
      headers:{"Content-Type":"application/json","Authorization":"Bearer "+key},
      body: JSON.stringify({
        model:"llama-3.3-70b-versatile",
        messages:[
          {role:"system",content:"Ești analist de fotbal. Răspunzi DOAR cu JSON valid, în română."},
          {role:"user",content:prompt},
        ],
        temperature:0.3,
      }),
    });
    if (!res.ok) throw new Error("Groq HTTP " + res.status);
    const j = await res.json();
    const text = j.choices[0].message.content;
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("Groq nu a returnat JSON valid.");
    return [JSON.parse(m[0]), []];
  };

  const callOpenRouter = async (prompt, key) => {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method:"POST",
      headers:{"Content-Type":"application/json","Authorization":"Bearer "+key},
      body: JSON.stringify({
        model:"meta-llama/llama-3.3-70b-instruct",
        messages:[
          {role:"system",content:"Ești analist de fotbal. Răspunzi DOAR cu JSON valid, în română."},
          {role:"user",content:prompt},
        ],
        temperature:0.3,
      }),
    });
    if (!res.ok) throw new Error("OpenRouter HTTP " + res.status);
    const j = await res.json();
    const text = j.choices[0].message.content;
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("OpenRouter nu a returnat JSON valid.");
    return [JSON.parse(m[0]), []];
  };

  const generateInBrowser = async (prov, key) => {
    const now = new Date(), day = ro(now), hmNow = hm(now);
    const fx = await fetchFixturesFromESPN();
    const modelName = {
      pollinations:"Pollinations AI · gratuit", gemini:"gemini-2.5-flash",
      groq:"groq/llama-3.3-70b", openrouter:"openrouter/llama-3.3-70b",
    }[prov] || prov;

    const out = { date:day, generated_at:now.toISOString(), model:modelName, note:"", tickets:[], sources:[], local:true };
    if (!Object.keys(fx).length) { out.note = "Azi nu mai sunt meciuri în ligile urmărite."; return out; }

    const lst = Object.entries(fx).map(([k,v]) => `${k} | ${v.kickoff} | ${v.league} | ${v.match}`).join("\n");
    const prompt = `Azi este ${day}, ora ${hmNow} (România). Alege DOAR din aceste meciuri reale, citând id-ul în "fixture":\n${lst}\nCreează 3 bilete: "safe" (2-3 selecții, ~2), "balanced" (3-4, ~5), "ambitious" (4-6, ~12). Reguli: un meci per bilet; "confidence" = probabilitate reală (1-95); "odds_estimated":true dacă nu știi cota exactă; "reasoning" = 1-2 propoziții cu fapte. Format: {"note":"","tickets":[{"id":"safe","summary":"...","selections":[{"fixture":"f1","market":"Dublă șansă","pick":"1X","odds":1.3,"odds_estimated":true,"confidence":80,"reasoning":"..."}]}]}`;

    const NM = { safe:"Sigur", balanced:"Echilibrat", ambitious:"Ambițios" };
    let data, srcs;
    if (prov === "pollinations") [data, srcs] = await callPollinations(prompt);
    else if (prov === "gemini") [data, srcs] = await callGemini(prompt, key);
    else if (prov === "groq") [data, srcs] = await callGroq(prompt, key);
    else [data, srcs] = await callOpenRouter(prompt, key);

    const done = {};
    for (const t of data.tickets || []) {
      const sels = [];
      for (const s of t.selections || []) {
        const f = fx[s.fixture];
        if (!f || !s.pick) continue;
        const odds = Math.round(parseFloat(s.odds)*100)/100;
        const conf = Math.max(1, Math.min(95, Math.round(parseFloat(s.confidence))));
        if (odds >= 1.01 && !sels.some(x => x.match === f.match)) {
          sels.push({ id:`${t.id}-${sels.length+1}`, ...f,
            market:String(s.market||"").slice(0,40), pick:String(s.pick).slice(0,60),
            odds, odds_estimated: s.odds_estimated !== false, confidence:conf,
            reasoning:String(s.reasoning||"").slice(0,400), result:"pending", score:"" });
        }
      }
      if (NM[t.id] && sels.length && !done[t.id]) {
        done[t.id] = { id:t.id, name:NM[t.id], summary:String(t.summary||"").slice(0,240), selections:sels,
          total_odds: Math.round(sels.reduce((a,x)=>a*x.odds,1)*100)/100,
          probability: Math.round(sels.reduce((a,x)=>a*x.confidence/100,1)*1000)/10, status:"pending" };
      }
    }
    const seen = {};
    (srcs||[]).forEach(s => s.url && (seen[s.url] = s));
    return { ...out, note:String(data.note||"").slice(0,400),
      tickets: Object.keys(NM).filter(k=>done[k]).map(k=>done[k]), sources:Object.values(seen).slice(0,8) };
  };

  // ── Bootstrap ──────────────────────────────────────────────────────────────
  // Load fixtures.json for the Meciuri tab
  fetch("data/fixtures.json?" + Date.now())
    .then(r => r.json())
    .then(j => { fixtures = j; })
    .catch(() => {});

  fetch("data/days.json?" + Date.now())
    .then(r => r.json())
    .then(j => {
      days = j.days || [];
      try {
        const l = JSON.parse(localStorage.getItem("sb_day") || "null");
        if (l && l.date === today) days = [l, ...days.filter(d => !d.demo && d.date !== l.date)];
        // restore saved key for current provider
        document.querySelectorAll("input[name=prov]").forEach(r => {
          if (!r.checked) return;
          if (r.value !== "pollinations") {
            try { $("apiKey").value = localStorage.getItem("sb_key_" + r.value) || ""; } catch {}
          }
        });
      } catch {}
      if (!days.length) throw new Error("empty");
      renderSlips();
    })
    .catch(() => {
      $("day-title").textContent = "Fără date";
      $("banner").hidden = false;
      $("banner").textContent = "Nu am putut încărca biletele. Rulează generatorul din Actions sau apasă ⚡ Generează.";
    });
})();
