(() => {
  const TYPES = [
    ["safe", "Sigur", "Risc scăzut"],
    ["balanced", "Echilibrat", "Raport optim"],
    ["ambitious", "Ambițios", "Cotă mare"],
  ];
  const ST = {
    won: "Câștigat",
    lost: "Pierdut",
    void: "Anulat",
    pending: "În așteptare",
  };
  const LG = {
    "eng.1": "Premier League",
    "esp.1": "La Liga",
    "ita.1": "Serie A",
    "ger.1": "Bundesliga",
    "fra.1": "Ligue 1",
    "uefa.champions": "Champions League",
    "uefa.europa": "Europa League",
    "uefa.europa.conf": "Conference League",
    "ned.1": "Eredivisie",
    "por.1": "Liga Portugal",
    "rou.1": "SuperLiga",
    "tur.1": "Süper Lig",
    "sco.1": "Scottish Premiership",
    "bel.1": "Pro League",
    "eng.2": "Championship",
  };
  const PROVIDER_META = {
    pollinations: { label: "Pollinations AI · gratuit", needsKey: false, placeholder: "" },
    gemini: { label: "Cheie Gemini (aistudio.google.com/apikey)", needsKey: true, placeholder: "AIza..." },
    groq: { label: "Cheie Groq (console.groq.com/keys)", needsKey: true, placeholder: "gsk_..." },
    openrouter: { label: "Cheie OpenRouter (openrouter.ai/keys)", needsKey: true, placeholder: "sk-or-..." },
  };
  const RO_TZ = { timeZone: "Europe/Bucharest" };

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    kids.forEach((k) => {
      if (k !== null && k !== undefined && k !== "") n.append(k);
    });
    return n;
  };
  const roDate = (d = new Date()) => d.toLocaleDateString("sv-SE", RO_TZ);
  const roTime = (d = new Date()) => d.toLocaleTimeString("sv-SE", { ...RO_TZ, hour: "2-digit", minute: "2-digit" });
  const fmtDate = (iso, opts) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat("ro-RO", opts).format(new Date(y, m - 1, d));
  };
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
  const initials = (name) =>
    (name || "FC")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();

  const today = roDate();
  let days = [];
  let fixtures = [];
  let idx = 0;
  let activeTier = "all";
  let stake = 50;
  let customSlip = [];

  try {
    customSlip = JSON.parse(localStorage.getItem("sb_custom") || "[]");
    if (!Array.isArray(customSlip)) customSlip = [];
  } catch {
    customSlip = [];
  }

  // ===== Clock =====
  const tickClock = () => {
    const node = $("ro-clock");
    if (node) node.textContent = `${roTime()} RO`;
  };
  tickClock();
  setInterval(tickClock, 30000);

  // ===== Toast =====
  let toastTimer = null;
  const toast = (msg) => {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.hidden = true;
    }, 2400);
  };

  // ===== Helpers =====
  const makeLogo = (url, teamName, cls = "team-logo") => {
    if (!url) {
      return el("span", "team-logo-fallback", initials(teamName));
    }
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    img.loading = "lazy";
    img.className = cls;
    img.onerror = () => img.replaceWith(el("span", "team-logo-fallback", initials(teamName)));
    return img;
  };

  const makeFormDots = (formStr) => {
    if (!formStr) return null;
    const wrap = el("span", "form-dots");
    formStr
      .toUpperCase()
      .slice(-5)
      .split("")
      .forEach((ch) => {
        if (!["W", "D", "L"].includes(ch)) return;
        const map = { W: "V", D: "E", L: "Î" };
        const d = el("span", `fdot ${ch}`, map[ch]);
        d.title = ch === "W" ? "Victorie" : ch === "D" ? "Egal" : "Înfrângere";
        wrap.append(d);
      });
    return wrap.childElementCount ? wrap : null;
  };

  const splitTeams = (s) => {
    if (s.home && s.away) return [s.home, s.away];
    const parts = (s.match || "").split(" - ");
    return parts.length >= 2 ? [parts[0], parts.slice(1).join(" - ")] : [s.match || "Meci", ""];
  };

  const formatSlipText = (t, dayDate) => {
    const lines = [
      `⚽ Sporting BET -- Bilet ${t.name} (${dayDate})`,
      ...t.selections.map(
        (s, i) => `${i + 1}. ${s.match} [${s.kickoff}] -- ${s.market}: ${s.pick} @ ${s.odds.toFixed(2)}`
      ),
      `📊 Cotă totală: ${t.total_odds.toFixed(2)} | Prob. estimată: ${t.probability}%`,
      `💰 Câștig potențial (${stake} RON): ${(t.total_odds * stake).toFixed(2)} RON`,
    ];
    return lines.join("\n");
  };

  // ===== View Switching =====
  const switchView = (view) => {
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
    document.querySelectorAll(".view").forEach((v) => {
      const on = v.id === `view-${view}`;
      v.hidden = !on;
      v.classList.toggle("is-active", on);
    });
    if (view !== "matches") $("builder").classList.add("is-collapsed");
    if (view === "matches") renderMatches();
    if (view === "history") renderHistory();
  };

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });
  $("brand-home").addEventListener("click", (e) => {
    e.preventDefault();
    switchView("tickets");
    idx = 0;
    renderDay();
    scrollTo({ top: 0, behavior: "smooth" });
  });

  // ===== Render Slip Card =====
  const renderSlip = (t, i, dayDate) => {
    const sw = el("article", "slip-wrap");
    sw.style.setProperty("--i", i);
    const slip = el("div", "slip");
    slip.dataset.tier = t.id;

    const metaInfo = TYPES.find((x) => x[0] === t.id) || ["", t.name, "Bilet AI"];
    const header = el(
      "div",
      "slip-header",
      el(
        "div",
        "",
        el("div", "slip-kicker", `${metaInfo[2]} · ${t.selections.length} selecții`),
        el("h3", "slip-name", t.name)
      ),
      el("span", `status-stamp ${t.status}`, ST[t.status] || t.status)
    );

    slip.append(el("div", "slip-top-stripe"), header);
    if (t.summary) slip.append(el("p", "slip-summary", t.summary));

    const ul = el("ul", "sel-list");
    t.selections.forEach((x) => {
      const [home, away] = splitTeams(x);
      const isTomorrow = x.match_date && x.match_date > dayDate;
      const timeBox = el("span", "sel-time", x.kickoff || "");
      if (isTomorrow) timeBox.append(el("span", "tag-tmr", "Mâine"));

      const teams = el(
        "div",
        "teams-row",
        el(
          "div",
          "team-line",
          el("div", "team-id", makeLogo(x.home_logo, home), el("span", "team-name", home)),
          makeFormDots(x.home_form)
        )
      );
      if (away) {
        teams.append(
          el(
            "div",
            "team-line",
            el("div", "team-id", makeLogo(x.away_logo, away), el("span", "team-name", away)),
            makeFormDots(x.away_form)
          )
        );
      }

      const oddsTag = x.odds_estimated
        ? el("span", "odds-tag est", "~EST")
        : el("span", "odds-tag real", "REAL");

      const pickRow = el(
        "div",
        "pick-row",
        el(
          "div",
          "pick-label",
          el("span", "pick-market", x.market || "Pariu"),
          el("span", "pick-value", x.pick)
        ),
        el("div", "pick-odds-wrap", oddsTag, el("span", "pick-odds", x.odds.toFixed(2)))
      );

      const bar = el("div", "conf-bar", el("i"));
      bar.firstChild.style.setProperty("--w", `${Math.max(5, Math.min(100, x.confidence || 0))}%`);
      const confRow = el("div", "conf-row", bar, el("span", "conf-txt", `Încredere ${x.confidence}%`));

      const li = el(
        "li",
        "sel-item",
        el("div", "sel-meta", timeBox, el("span", "", x.league || "")),
        teams,
        pickRow,
        confRow
      );

      if (x.reasoning || x.venue) {
        const det = el("details", "sel-details", el("summary", "", "Analiză AI"));
        if (x.reasoning) det.append(el("p", "", x.reasoning));
        const extra = [x.venue ? `Stadion: ${x.venue}` : "", x.home_record && x.away_record ? `Bilanț: ${x.home_record} vs ${x.away_record}` : ""].filter(Boolean);
        if (extra.length) det.append(el("p", "", extra.join(" · ")));
        li.append(det);
      }

      if (x.result && x.result !== "pending") {
        li.append(el("span", `sel-result ${x.result}`, `${ST[x.result]}${x.score ? ` · ${x.score}` : ""}`));
      }
      ul.append(li);
    });

    const copyBtn = el("button", "btn-copy", "Copiază bilet");
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(formatSlipText(t, dayDate));
        toast(`Biletul ${t.name} a fost copiat!`);
      } catch {
        toast("Nu am putut copia automat.");
      }
    });

    const total = el(
      "div",
      "slip-total",
      el(
        "div",
        "tot-top",
        el("div", "tot-label", "Cotă totală", el("small", "", `Probabilitate estimată: ${t.probability}%`)),
        el("div", "tot-odds", t.total_odds.toFixed(2))
      ),
      el(
        "div",
        "tot-bottom",
        el("div", "pot-return", `Câștig (${stake} RON)`, el("strong", "", `${(t.total_odds * stake).toFixed(2)} RON`)),
        copyBtn
      )
    );

    slip.append(ul, total);
    sw.append(slip);
    return sw;
  };

  // ===== Render Day =====
  const renderDay = () => {
    const d = days[idx];
    if (!d) {
      $("day-title").textContent = "Fără bilete";
      $("banner").hidden = false;
      $("banner").textContent = "Apasa pe Genereaza pentru a crea biletele de azi gratuit cu AI.";
      $("slips").replaceChildren();
      return;
    }

    const label = cap(fmtDate(d.date, { weekday: "long", day: "numeric", month: "long" }));
    $("day-title").textContent = d.date === today ? `${label} · Azi` : label;
    $("prev-day").disabled = idx >= days.length - 1;
    $("next-day").disabled = idx <= 0;

    const meta = $("model-meta");
    meta.replaceChildren();
    if (d.model) {
      const shortModel = d.model.includes(" (") ? d.model.split(" (")[0] : d.model;
      const badge = el("span", "model-badge", shortModel);
      badge.title = d.model;
      meta.append(badge);
    }

    const b = $("banner");
    let msg = "";
    if (d.local) msg = "Bilet generat instant în browserul tău (salvat local, nu în repo).";
    else if (d.demo) msg = "Date demonstrative.";
    else if (idx === 0 && d.date < today) msg = "Biletele de azi nu au fost generate. Apasa Genereaza (gratuit, fara cheie!) sau vezi ultima zi disponibila.";
    else if (!d.tickets || !d.tickets.length) msg = d.note || "Nu au fost meciuri disponibile în această zi.";
    else if (d.note) msg = d.note;
    b.hidden = !msg;
    b.textContent = msg;

    const list = (d.tickets || []).filter((t) => activeTier === "all" || t.id === activeTier);
    $("slips").replaceChildren(...list.map((t, i) => renderSlip(t, i, d.date)));

    const src = $("sources");
    src.replaceChildren();
    const valid = (d.sources || []).filter((s) => s && s.url).slice(0, 6);
    if (valid.length) {
      src.hidden = false;
      src.append(el("span", "", "Surse date & analiză:"));
      valid.forEach((s) => {
        const a = el("a", "", s.title || s.url);
        a.href = s.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        src.append(a);
      });
    } else {
      src.hidden = true;
    }
  };

  $("prev-day").addEventListener("click", () => {
    if (idx < days.length - 1) {
      idx++;
      renderDay();
    }
  });
  $("next-day").addEventListener("click", () => {
    if (idx > 0) {
      idx--;
      renderDay();
    }
  });

  document.querySelectorAll(".pill[data-tier]").forEach((p) => {
    p.addEventListener("click", () => {
      activeTier = p.dataset.tier;
      document.querySelectorAll(".pill[data-tier]").forEach((x) => x.classList.toggle("is-active", x === p));
      renderDay();
    });
  });

  document.querySelectorAll(".stake-pill").forEach((p) => {
    p.addEventListener("click", () => {
      stake = Number(p.dataset.stake) || 50;
      document.querySelectorAll(".stake-pill").forEach((x) => x.classList.toggle("is-active", x === p));
      renderDay();
    });
  });

  // ===== Render Matches Board & Custom Slip Builder =====
  const saveCustomSlip = () => {
    try {
      localStorage.setItem("sb_custom", JSON.stringify(customSlip));
    } catch {}
  };

  const renderBuilder = () => {
    const box = $("builder");
    if (!customSlip.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    $("builder-count").textContent = String(customSlip.length);
    const total = customSlip.reduce((acc, x) => acc * x.odds, 1);
    $("builder-odds-head").textContent = total.toFixed(2);
    const stVal = Math.max(1, parseFloat($("builder-stake-input").value) || 50);
    $("builder-return-val").textContent = `${(total * stVal).toFixed(2)} RON`;

    $("builder-list").replaceChildren(
      ...customSlip.map((x, i) => {
        const rm = el("button", "builder-rm", "x");
        rm.title = "Elimină";
        rm.addEventListener("click", () => {
          customSlip.splice(i, 1);
          saveCustomSlip();
          renderBuilder();
          renderMatches();
        });
        return el(
          "li",
          "builder-item",
          el("div", "", el("strong", "", `${x.match}`), el("small", "", `${x.market}: ${x.pick} @ ${x.odds.toFixed(2)}`)),
          rm
        );
      })
    );
  };

  $("builder-toggle").addEventListener("click", () => {
    $("builder").classList.toggle("is-collapsed");
  });
  $("builder-stake-input").addEventListener("input", renderBuilder);
  $("builder-clear").addEventListener("click", () => {
    customSlip = [];
    saveCustomSlip();
    renderBuilder();
    renderMatches();
  });
  $("builder-copy").addEventListener("click", async () => {
    const total = customSlip.reduce((acc, x) => acc * x.odds, 1);
    const stVal = Math.max(1, parseFloat($("builder-stake-input").value) || 50);
    const text = [
      `⚽ Sporting BET -- Biletul meu (${today})`,
      ...customSlip.map((x, i) => `${i + 1}. ${x.match} -- ${x.market}: ${x.pick} @ ${x.odds.toFixed(2)}`),
      `📊 Cotă totală: ${total.toFixed(2)} | Câștig (${stVal} RON): ${(total * stVal).toFixed(2)} RON`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("Biletul personal a fost copiat!");
    } catch {
      toast("Nu am putut copia automat.");
    }
  });

  const togglePick = (m, market, pick, odds) => {
    const existingIdx = customSlip.findIndex((x) => x.key === `${m.match}|${m.match_date}`);
    if (existingIdx !== -1 && customSlip[existingIdx].pick === pick && customSlip[existingIdx].market === market) {
      customSlip.splice(existingIdx, 1);
    } else {
      const entry = { key: `${m.match}|${m.match_date}`, match: m.match, market, pick, odds };
      if (existingIdx !== -1) customSlip[existingIdx] = entry;
      else customSlip.push(entry);
    }
    saveCustomSlip();
    renderBuilder();
    renderMatches();
  };

  const renderMatches = () => {
    const q = ($("match-search").value || "").trim().toLowerCase();
    const lg = $("league-filter").value || "all";

    const sel = $("league-filter");
    if (sel.options.length <= 1 && fixtures.length) {
      const leagues = [...new Set(fixtures.map((m) => m.league))].sort();
      leagues.forEach((l) => {
        const o = document.createElement("option");
        o.value = l;
        o.textContent = l;
        sel.append(o);
      });
    }

    const filtered = fixtures.filter((m) => {
      if (lg !== "all" && m.league !== lg) return false;
      if (q && !`${m.match} ${m.league}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const container = $("matches-list");
    if (!filtered.length) {
      container.replaceChildren(
        el("div", "notice", fixtures.length ? "Niciun meci nu corespunde filtrului." : "Încă nu sunt meciuri încărcate. Reîncearcă mai târziu sau apasă Generează.")
      );
      return;
    }

    const grouped = new Map();
    filtered.forEach((m) => {
      if (!grouped.has(m.league)) grouped.set(m.league, []);
      grouped.get(m.league).push(m);
    });

    container.replaceChildren(
      ...[...grouped.entries()].map(([league, items]) => {
        const card = el(
          "div",
          "league-group",
          el("div", "league-group-head", league, el("span", "", `${items.length} ${items.length === 1 ? "meci" : "meciuri"}`))
        );

        items.forEach((m) => {
          const isTmr = m.match_date && m.match_date > today;
          const timeCol = el("div", "match-time", m.kickoff, el("small", "", isTmr ? "Mâine" : "Azi"));
          const teamsCol = el(
            "div",
            "match-teams",
            el("div", "mt-line", makeLogo(m.home_logo, m.home), el("span", "", m.home), m.home_record ? el("span", "mt-rec", m.home_record) : ""),
            el("div", "mt-line", makeLogo(m.away_logo, m.away), el("span", "", m.away), m.away_record ? el("span", "mt-rec", m.away_record) : "")
          );

          const o = m.odds || {};
          const opts = [
            ["1X2", "1", o["1"], "1"],
            ["1X2", "X", o["X"], "X"],
            ["1X2", "2", o["2"], "2"],
            ["Goluri", "Peste 2.5", o["O2.5"], "P2.5"],
            ["Goluri", "Sub 2.5", o["U2.5"], "S2.5"],
          ].filter((x) => typeof x[2] === "number");

          let oddsCol;
          if (opts.length) {
            oddsCol = el(
              "div",
              "odds-grid",
              ...opts.map(([mkt, pk, val, short]) => {
                const picked = customSlip.some((c) => c.key === `${m.match}|${m.match_date}` && c.pick === pk && c.market === mkt);
                const btn = el("button", `odd-btn${picked ? " is-picked" : ""}`, el("span", "", short), el("b", "", val.toFixed(2)));
                btn.addEventListener("click", () => togglePick(m, mkt, pk, val));
                return btn;
              })
            );
          } else {
            oddsCol = el("div", "no-odds", "Cote indisponibile");
          }

          card.append(el("div", "match-row", timeCol, teamsCol, oddsCol));
        });
        return card;
      })
    );
  };

  $("match-search").addEventListener("input", renderMatches);
  $("league-filter").addEventListener("change", renderMatches);

  // ===== Render History & Win Rate =====
  const renderHistory = () => {
    const real = days.filter((d) => !d.demo && !d.local);
    const all = real.flatMap((d) => d.tickets || []);
    const done = all.filter((t) => t.status === "won" || t.status === "lost");
    const wonCount = done.filter((t) => t.status === "won").length;

    const kpi = (val, label, sub, accent = false) =>
      el("div", "kpi-card", el("div", `kpi-val${accent ? " accent" : ""}`, val), el("div", "kpi-label", label), el("div", "kpi-sub", sub));

    const rateAll = done.length ? `${Math.round((100 * wonCount) / done.length)}%` : "-";
    const cards = [
      kpi(rateAll, "Rată globală de câștig", `${wonCount} din ${done.length} bilete verificate`, done.length > 0),
      kpi(String(all.filter((t) => t.status === "pending").length), "Bilete în așteptare", "Verificare automată ESPN"),
      ...TYPES.map(([id, name]) => {
        const arr = done.filter((t) => t.id === id);
        const w = arr.filter((t) => t.status === "won").length;
        return kpi(arr.length ? `${Math.round((100 * w) / arr.length)}%` : "-", name, `${w} / ${arr.length} câștigate`);
      }),
    ];
    $("stats").replaceChildren(...cards);

    $("win-chart").replaceChildren(
      ...TYPES.map(([id, name]) => {
        const arr = done.filter((t) => t.id === id);
        const w = arr.filter((t) => t.status === "won").length;
        const pct = arr.length ? Math.round((100 * w) / arr.length) : 0;
        const fill = el("div", `bar-fill ${id}`);
        fill.style.width = `${pct}%`;
        return el(
          "div",
          "bar-row",
          el("span", "bar-name", name),
          el("div", "bar-track", fill),
          el("span", "bar-val", arr.length ? `${pct}% (${w}/${arr.length})` : "fără date")
        );
      })
    );

    $("days").replaceChildren(
      ...real.map((d) => {
        const chips =
          d.tickets && d.tickets.length
            ? d.tickets.map((t) => el("span", `hist-chip ${t.status}`, `${t.name} ${t.total_odds.toFixed(2)} · ${ST[t.status]}`))
            : [el("span", "hist-chip", d.note || "Fără bilete")];
        const row = el(
          "button",
          "day-item",
          el("span", "day-item-date", cap(fmtDate(d.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))),
          el("div", "day-item-chips", ...chips),
          el("span", "day-open", "Deschide ->")
        );
        row.addEventListener("click", () => {
          idx = days.indexOf(d);
          switchView("tickets");
          renderDay();
          scrollTo({ top: 0, behavior: "smooth" });
        });
        return row;
      })
    );
  };

  // ===== Generator Drawer (Free Zero-Key Pollinations + Optional Gemini/Groq/OpenRouter) =====
  const toggleGen = (open) => {
    const p = $("gen-panel");
    const next = open !== undefined ? open : p.hidden;
    p.hidden = !next;
    $("toggle-gen").setAttribute("aria-expanded", String(next));
  };
  $("toggle-gen").addEventListener("click", () => toggleGen());
  $("close-gen").addEventListener("click", () => toggleGen(false));

  const syncProviderUI = () => {
    const prov = $("ai-provider").value;
    const meta = PROVIDER_META[prov];
    $("key-field").hidden = !meta.needsKey;
    $("key-label").textContent = meta.label;
    $("api-key").placeholder = meta.placeholder;
    try {
      $("api-key").value = localStorage.getItem(`sb_key_${prov}`) || "";
    } catch {}
  };
  $("ai-provider").addEventListener("change", syncProviderUI);
  syncProviderUI();

  const americanToDecimal = (raw) => {
    if (raw == null) return null;
    const s = String(raw).trim().toUpperCase();
    if (s === "EVEN" || s === "EV") return 2.0;
    const v = parseFloat(s.replace("+", ""));
    if (!v || Number.isNaN(v)) return null;
    const dec = v > 0 ? v / 100 + 1 : 100 / Math.abs(v) + 1;
    return dec >= 1.01 && dec <= 100 ? Math.round(dec * 100) / 100 : null;
  };

  const fetchEspnFixtures = async () => {
    const now = new Date();
    const dates = [today];
    const tmr = new Date(now.getTime() + 86400000);
    const tomorrowStr = roDate(tmr);

    const grab = async (dStr) => {
      const rows = (
        await Promise.all(
          Object.entries(LG).map(async ([code, name]) => {
            try {
              const r = await fetch(
                `https://site.api.espn.com/apis/site/v2/sports/soccer/${code}/scoreboard?dates=${dStr.replaceAll("-", "")}`
              );
              if (!r.ok) return [];
              const j = await r.json();
              return (j.events || []).flatMap((e) => {
                try {
                  if (e.status?.type?.state !== "pre") return [];
                  const comp = e.competitions[0];
                  const dt = new Date(e.date);
                  if (dt <= now) return [];
                  const hc = comp.competitors.find((x) => x.homeAway === "home");
                  const ac = comp.competitors.find((x) => x.homeAway === "away");
                  const oRaw = (comp.odds || []).find((x) => x);
                  const odds = {};
                  if (oRaw) {
                    const o1 = americanToDecimal(oRaw.moneyline?.home?.close?.odds || oRaw.moneyline?.home?.open?.odds);
                    const ox = americanToDecimal(oRaw.moneyline?.draw?.close?.odds || oRaw.moneyline?.draw?.open?.odds);
                    const o2 = americanToDecimal(oRaw.moneyline?.away?.close?.odds || oRaw.moneyline?.away?.open?.odds);
                    const over = americanToDecimal(oRaw.total?.over?.close?.odds || oRaw.total?.over?.open?.odds);
                    const under = americanToDecimal(oRaw.total?.under?.close?.odds || oRaw.total?.under?.open?.odds);
                    if (o1) odds["1"] = o1;
                    if (ox) odds["X"] = ox;
                    if (o2) odds["2"] = o2;
                    if (o1 && ox && o2) {
                      const p1 = 1 / o1, px = 1 / ox, p2 = 1 / o2, s = p1 + px + p2;
                      const margin = Math.max(1.03, Math.min(1.12, s));
                      odds["1X"] = Math.round(Math.max(1.02, 1 / (((p1 + px) / s) * margin)) * 100) / 100;
                      odds["X2"] = Math.round(Math.max(1.02, 1 / (((px + p2) / s) * margin)) * 100) / 100;
                      odds["12"] = Math.round(Math.max(1.02, 1 / (((p1 + p2) / s) * margin)) * 100) / 100;
                    }
                    if (over) odds["O2.5"] = over;
                    if (under) odds["U2.5"] = under;
                  }
                  return [
                    {
                      event_id: String(e.id || ""),
                      league_code: code,
                      league: name,
                      match_date: roDate(dt),
                      kickoff: roTime(dt),
                      match: `${hc.team.displayName} - ${ac.team.displayName}`,
                      home: hc.team.displayName,
                      away: ac.team.displayName,
                      home_logo: hc.team.logo || "",
                      away_logo: ac.team.logo || "",
                      home_form: String(hc.form || "").slice(-5),
                      away_form: String(ac.form || "").slice(-5),
                      home_record: hc.records?.[0]?.summary || "",
                      away_record: ac.records?.[0]?.summary || "",
                      venue: comp.venue?.fullName || "",
                      odds,
                    },
                  ];
                } catch {
                  return [];
                }
              });
            } catch {
              return [];
            }
          })
        )
      ).flat();
      return rows;
    };

    let all = await grab(dates[0]);
    let incTmr = false;
    if (all.length < 6) {
      const more = await grab(tomorrowStr);
      if (more.length) {
        all = all.concat(more);
        incTmr = true;
      }
    }
    return { rows: all.slice(0, 26), incTmr };
  };

  const extractJson = (txt) => {
    const clean = (txt || "").replace(/```(?:json)?/gi, "").trim();
    const s = clean.indexOf("{");
    const e = clean.lastIndexOf("}");
    if (s === -1 || e <= s) throw new Error("Răspunsul AI nu conține JSON valid.");
    return JSON.parse(clean.slice(s, e + 1));
  };

  const callBrowserAI = async (provider, key, prompt) => {
    const sys = "Ești analist de fotbal. Răspunzi DOAR cu JSON valid, în română, fără markdown. Folosești STRICT meciurile și cotele primite.";
    if (provider === "pollinations") {
      const r = await fetch("https://text.pollinations.ai/openai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "openai-fast",
          messages: [
            { role: "system", content: sys },
            { role: "user", content: prompt },
          ],
          temperature: 0.3,
          jsonMode: true,
        }),
      });
      if (!r.ok) throw new Error(`Pollinations HTTP ${r.status} (limite de rată gratuite -- așteaptă 30-45s și încearcă iar)`);
      const j = await r.json();
      return { data: extractJson(j.choices?.[0]?.message?.content || ""), model: `Pollinations AI · gratuit (${j.model || "openai-fast"})` };
    }
    if (provider === "gemini") {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.3, responseMimeType: "application/json" },
        }),
      });
      if (!r.ok) throw new Error(`Gemini HTTP ${r.status}: ${(await r.text()).slice(0, 140)}`);
      const j = await r.json();
      const txt = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
      return { data: extractJson(txt), model: "gemini-2.5-flash" };
    }
    const url = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : "https://openrouter.ai/api/v1/chat/completions";
    const model = provider === "groq" ? "llama-3.3-70b-versatile" : "meta-llama/llama-3.3-70b-instruct:free";
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: sys },
          { role: "user", content: prompt },
        ],
        temperature: 0.3,
      }),
    });
    if (!r.ok) throw new Error(`${provider} HTTP ${r.status}: ${(await r.text()).slice(0, 140)}`);
    const j = await r.json();
    return { data: extractJson(j.choices?.[0]?.message?.content || ""), model: `${provider} (${j.model || model})` };
  };

  $("btn-generate").addEventListener("click", async () => {
    const prov = $("ai-provider").value;
    const key = $("api-key").value.trim();
    if (PROVIDER_META[prov].needsKey && !key) {
      $("gen-status").textContent = "Introdu cheia API pentru furnizorul selectat (sau alege Pollinations gratuit fără cheie).";
      return;
    }
    const btn = $("btn-generate");
    btn.disabled = true;
    $("gen-status").textContent = "1/2 Citesc meciurile și cotele reale de la ESPN...";

    try {
      const { rows, incTmr } = await fetchEspnFixtures();
      if (!rows.length) throw new Error("Nu am găsit meciuri viitoare în ligile urmărite.");
      fixtures = rows;
      $("match-count").hidden = false;
      $("match-count").textContent = String(rows.length);

      const fx = Object.fromEntries(rows.map((r, i) => [`f${i + 1}`, r]));
      const lst = Object.entries(fx)
        .map(([id, v]) => {
          const op = ["1", "X", "2", "1X", "X2", "12", "O2.5", "U2.5"]
            .filter((k) => v.odds[k])
            .map((k) => `${k}=${v.odds[k]}`)
            .join(", ");
          return `${id} | ${v.match_date === today ? "Azi" : "Mâine"} ${v.kickoff} | ${v.league} | ${v.match}${v.home_form ? ` | Formă: ${v.home_form}/${v.away_form}` : ""}${op ? ` | Cote: ${op}` : ""}`;
        })
        .join("\n");

      const prompt = `Azi este ${today}. Alege DOAR din aceste meciuri reale (id în "fixture"):
${lst}
Creează 3 bilete în română: "safe" (2-3 selecții, cotă ~2), "balanced" (3-4, ~5), "ambitious" (4-5, ~12).
Piețe: "1X2" (1/X/2), "Dublă șansă" (1X/X2/12), "Goluri" (Peste 2.5 / Sub 2.5), "Ambele marchează" (GG/NG).
Preia cotele exacte dacă sunt în listă. "reasoning" = 1-2 propoziții concrete în română.
Format JSON: {"note":"...","tickets":[{"id":"safe","summary":"...","selections":[{"fixture":"f1","market":"Dublă șansă","pick":"1X","odds":1.3,"confidence":75,"reasoning":"..."}]}]}`;

      $("gen-status").textContent = `2/2 Analizez cu ${prov === "pollinations" ? "Pollinations AI gratuit" : prov}... (~15-30 secunde)`;
      const { data, model } = await callBrowserAI(prov, key, prompt);

      const rawT = data.tickets;
      const listT = Array.isArray(rawT)
        ? rawT.filter((x) => x && typeof x === "object")
        : rawT && typeof rawT === "object"
        ? Object.entries(rawT).map(([k, v]) => ({ id: k, ...(v || {}) }))
        : [];

      const names = { safe: "Sigur", balanced: "Echilibrat", ambitious: "Ambițios" };
      const done = {};
      listT.forEach((t) => {
        const tid = String(t.id || "").toLowerCase();
        if (!names[tid] || done[tid]) return;
        const sels = [];
        (Array.isArray(t.selections) ? t.selections : []).forEach((s) => {
          const f = fx[s?.fixture];
          const odds = Math.round(parseFloat(s?.odds) * 100) / 100;
          const conf = Math.max(15, Math.min(90, Math.round(parseFloat(s?.confidence || 55))));
          if (f && s.pick && odds >= 1.01 && !sels.some((x) => x.match === f.match)) {
            sels.push({
              id: `${tid}-${sels.length + 1}`,
              ...f,
              market: String(s.market || "Pariu").slice(0, 40),
              pick: String(s.pick).slice(0, 60),
              odds,
              odds_estimated: !Object.values(f.odds || {}).some((v) => Math.abs(v - odds) < 0.02),
              confidence: conf,
              reasoning: String(s.reasoning || "").slice(0, 400),
              result: "pending",
              score: "",
            });
          }
        });
        if (sels.length) {
          done[tid] = {
            id: tid,
            name: names[tid],
            summary: String(t.summary || "").slice(0, 240),
            selections: sels,
            total_odds: Math.round(sels.reduce((a, x) => a * x.odds, 1) * 100) / 100,
            probability: Math.round(sels.reduce((a, x) => a * (x.confidence / 100), 1) * 1000) / 10,
            status: "pending",
          };
        }
      });

      const tickets = ["safe", "balanced", "ambitious"].filter((k) => done[k]).map((k) => done[k]);
      if (!tickets.length) throw new Error("AI-ul nu a returnat bilete valide. Încearcă din nou.");

      const newDay = {
        date: today,
        generated_at: new Date().toISOString(),
        model,
        includes_tomorrow: incTmr,
        note: String(data.note || (incTmr ? "Include și meciuri de mâine." : "")).slice(0, 320),
        tickets,
        sources: [{ title: "ESPN Soccer API", url: "https://www.espn.com/soccer/scoreboard" }],
        local: true,
      };
      try {
        if (key) localStorage.setItem(`sb_key_${prov}`, key);
        localStorage.setItem("sb_day", JSON.stringify(newDay));
      } catch {}
      days = [newDay, ...days.filter((x) => x.date !== today)];
      idx = 0;
      renderDay();
      renderHistory();
      renderMatches();
      switchView("tickets");
      $("gen-status").textContent = `Gata! ${tickets.length} bilete generate cu ${model}.`;
      toast("Bilete noi generate!");
    } catch (e) {
      $("gen-status").textContent = `Eroare: ${e.message}`;
    } finally {
      btn.disabled = false;
    }
  });

  // ===== Boot =====
  const boot = async () => {
    try {
      const [daysRes, fxRes] = await Promise.all([
        fetch(`data/days.json?t=${Date.now()}`).then((r) => r.json()),
        fetch(`data/fixtures.json?t=${Date.now()}`).then((r) => (r.ok ? r.json() : { matches: [] })).catch(() => ({ matches: [] })),
      ]);
      days = daysRes.days || [];
      fixtures = fxRes.matches || [];
      if (fixtures.length) {
        $("match-count").hidden = false;
        $("match-count").textContent = String(fixtures.length);
      }
      try {
        const localDay = JSON.parse(localStorage.getItem("sb_day") || "null");
        if (localDay && localDay.date === today && localDay.tickets?.length) {
          const serverToday = days.find((d) => d.date === today && d.tickets?.length);
          if (!serverToday) {
            days = [localDay, ...days.filter((d) => d.date !== today)];
          }
        }
      } catch {}
      renderDay();
      renderHistory();
      renderBuilder();
    } catch {
      $("day-title").textContent = "Eroare încărcare";
      $("banner").hidden = false;
      $("banner").textContent = "Nu am putut încărca datele. Reîncarcă pagina sau apasă Generează.";
    }
  };

  boot();
})();
