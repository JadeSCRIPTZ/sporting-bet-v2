#!/usr/bin/env python3
"""Sporting BET v2 – bilete zilnice fără cheie (Pollinations AI) sau cu Gemini/Groq/OpenRouter."""
import json, os, re, sys, time, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

DATA = Path(__file__).resolve().parent.parent / "docs" / "data" / "days.json"
FIXTURES_OUT = Path(__file__).resolve().parent.parent / "docs" / "data" / "fixtures.json"
TZ = ZoneInfo("Europe/Bucharest")
NAMES = {"safe": "Sigur", "balanced": "Echilibrat", "ambitious": "Ambițios"}
SYSTEM = ("Ești analist de fotbal. Răspunzi DOAR cu JSON valid, în română. "
          "Ești sincer despre incertitudine și nu promiți câștiguri.")

LEAGUES = {
    "eng.1": "Premier League", "esp.1": "La Liga", "ita.1": "Serie A",
    "ger.1": "Bundesliga", "fra.1": "Ligue 1", "ned.1": "Eredivisie",
    "por.1": "Liga Portugal", "rou.1": "SuperLiga", "tur.1": "Süper Lig",
    "sco.1": "Scottish Premiership", "bel.1": "Pro League",
    "uefa.champions": "Champions League", "uefa.europa": "Europa League",
    "uefa.europa.conf": "Conference League", "eng.2": "Championship",
}
TOP_KEYWORDS = (
    "Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1",
    "Champions", "Europa", "Conference", "Eredivisie", "Liga Portugal",
    "SuperLiga", "Süper Lig", "Championship", "Scottish", "Pro League",
)


class ApiError(RuntimeError):
    pass


# ── HTTP helper ─────────────────────────────────────────────────────────────

def call(url, body=None, headers=None):
    data = json.dumps(body).encode() if body else None
    hdr = {"Content-Type": "application/json", **(headers or {})}
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, data, hdr)
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")[:400]
            if e.code in (429, 500, 503) and attempt < 2:
                time.sleep(30 * (attempt + 1))
                continue
            raise ApiError(f"HTTP {e.code}: {msg}")
        except urllib.error.URLError as e:
            if attempt < 2:
                time.sleep(10)
                continue
            raise ApiError(str(e))


# ── AI providers (fallback chain) ────────────────────────────────────────────

def ask_pollinations(prompt):
    """Gratuit, anonim, fără cheie."""
    body = {
        "model": "openai",
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
    }
    res = call("https://text.pollinations.ai/openai", body)
    text = res["choices"][0]["message"]["content"]
    m = re.search(r'\{.*\}', text, re.DOTALL)
    if not m:
        raise ApiError("Pollinations nu a returnat JSON valid.")
    return json.loads(m.group()), []


def ask_gemini(prompt):
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise ApiError("GEMINI_API_KEY lipsă")
    model = os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = {
        "systemInstruction": {"parts": [{"text": SYSTEM}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "tools": [{"google_search": {}}],
        "generationConfig": {"temperature": 0.3},
    }
    res = call(url, body, {"x-goog-api-key": key})
    cand = (res.get("candidates") or [{}])[0]
    text = "".join(p.get("text", "") for p in cand.get("content", {}).get("parts", []))
    srcs = [
        {"title": c["web"].get("title", ""), "url": c["web"]["uri"]}
        for c in cand.get("groundingMetadata", {}).get("groundingChunks", [])
        if c.get("web", {}).get("uri")
    ]
    m = re.search(r'\{.*\}', text, re.DOTALL)
    if not m:
        raise ApiError("Gemini nu a returnat JSON valid.")
    return json.loads(m.group()), srcs


def ask_groq(prompt):
    key = os.environ.get("GROQ_API_KEY")
    if not key:
        raise ApiError("GROQ_API_KEY lipsă")
    body = {
        "model": "llama-3.3-70b-versatile",
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
    }
    res = call("https://api.groq.com/openai/v1/chat/completions", body,
               {"Authorization": f"Bearer {key}"})
    text = res["choices"][0]["message"]["content"]
    m = re.search(r'\{.*\}', text, re.DOTALL)
    if not m:
        raise ApiError("Groq nu a returnat JSON valid.")
    return json.loads(m.group()), []


def ask_openrouter(prompt):
    key = os.environ.get("OPENROUTER_API_KEY")
    if not key:
        raise ApiError("OPENROUTER_API_KEY lipsă")
    body = {
        "model": "meta-llama/llama-3.3-70b-instruct",
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
    }
    res = call("https://openrouter.ai/api/v1/chat/completions", body,
               {"Authorization": f"Bearer {key}"})
    text = res["choices"][0]["message"]["content"]
    m = re.search(r'\{.*\}', text, re.DOTALL)
    if not m:
        raise ApiError("OpenRouter nu a returnat JSON valid.")
    return json.loads(m.group()), []


def ask(prompt):
    """Încearcă providerii în ordine: Gemini → Groq → OpenRouter → Pollinations."""
    errors = []
    for fn in (ask_gemini, ask_groq, ask_openrouter, ask_pollinations):
        try:
            return fn(prompt)
        except ApiError as e:
            errors.append(f"{fn.__name__}: {e}")
            print(f"[AI fallback] {errors[-1]}", file=sys.stderr)
    raise ApiError("Toți providerii AI au eșuat:\n" + "\n".join(errors))


# ── ESPN fixtures + odds ─────────────────────────────────────────────────────

def _espn_logo(team_id):
    return f"https://a.espncdn.com/i/teamlogos/soccer/500/{team_id}.png"


def _espn_events(league_code, date_str):
    """Returnează lista de events ESPN pentru o ligă și dată."""
    try:
        res = call(
            f"https://site.api.espn.com/apis/site/v2/sports/soccer/{league_code}"
            f"/scoreboard?dates={date_str}"
        )
        return res.get("events", [])
    except ApiError:
        return []


def _dk_odds(event):
    """Extrage cotele DraftKings (american) și le convertește în europene (zecimale)."""
    def am2eu(v):
        v = float(v)
        return round(v / 100 + 1, 2) if v > 0 else round(100 / abs(v) + 1, 2)

    odds = {"home": None, "draw": None, "away": None, "over25": None, "under25": None}
    for comp in event.get("competitions", []):
        for line in comp.get("odds", []):
            if "draftkings" not in line.get("provider", {}).get("name", "").lower():
                continue
            try:
                odds["home"] = am2eu(line["homeTeamOdds"]["moneyLine"])
                odds["draw"] = am2eu(line["drawOdds"]["moneyLine"])
                odds["away"] = am2eu(line["awayTeamOdds"]["moneyLine"])
            except (KeyError, TypeError, ValueError):
                pass
            for ou in line.get("overUnders", []):
                try:
                    if abs(float(ou.get("total", 0)) - 2.5) < 0.01:
                        odds["over25"] = am2eu(ou["over"]["moneyLine"])
                        odds["under25"] = am2eu(ou["under"]["moneyLine"])
                except (KeyError, TypeError, ValueError):
                    pass
    # Cotele combinate orientative (1X, X2, 12)
    h, d, a = odds["home"], odds["draw"], odds["away"]
    if h and d and a:
        odds["1x"] = round(1 / (1/h + 1/d), 2)
        odds["x2"] = round(1 / (1/d + 1/a), 2)
        odds["12"] = round(1 / (1/h + 1/a), 2)
    return odds


def _espn_form(league_code, team_id):
    """Ultimele 5 rezultate (V/E/Î) din ESPN."""
    try:
        res = call(
            f"https://site.api.espn.com/apis/site/v2/sports/soccer/{league_code}"
            f"/teams/{team_id}/schedule?limit=10"
        )
        form = []
        for e in reversed(res.get("events", [])):
            comp = e.get("competitions", [{}])[0]
            status = comp.get("status", {}).get("type", {}).get("state", "")
            if status != "post":
                continue
            for c in comp.get("competitors", []):
                if str(c.get("id")) == str(team_id):
                    winner = c.get("winner")
                    if winner is True:
                        form.append("V")
                    elif winner is False:
                        form.append("Î")
                    else:
                        form.append("E")
                    break
            if len(form) >= 5:
                break
        return list(reversed(form))
    except ApiError:
        return []


def fixtures(now):
    """Meciuri reale de azi (și mâine dacă sunt sub 6 azi), cu cote și formă."""
    rows = {}
    idx = 0

    def fetch_day(dt, tag=None):
        nonlocal idx
        date_str = f"{dt:%Y%m%d}"
        for code, league_name in LEAGUES.items():
            for event in _espn_events(code, date_str):
                try:
                    comp = event["competitions"][0]
                    competitors = comp["competitors"]
                    home_c = next(x for x in competitors if x["homeAway"] == "home")
                    away_c = next(x for x in competitors if x["homeAway"] == "away")
                    h_name = home_c["team"]["displayName"]
                    a_name = away_c["team"]["displayName"]
                    h_id = home_c["team"].get("id", "")
                    a_id = away_c["team"].get("id", "")
                    t = datetime.fromisoformat(event["date"].replace("Z", "+00:00")).astimezone(TZ)
                    state = event.get("status", {}).get("type", {}).get("state", "")
                    if state != "pre":
                        continue
                    if dt.date() == now.date() and t <= now:
                        continue
                except (KeyError, StopIteration, ValueError):
                    continue

                odds = _dk_odds(event)
                h_form = _espn_form(code, h_id) if h_id else []
                a_form = _espn_form(code, a_id) if a_id else []

                idx += 1
                key = f"f{idx}"
                rows[key] = {
                    "match": f"{h_name} - {a_name}",
                    "league": league_name,
                    "kickoff": f"{t:%H:%M}",
                    "date": f"{t:%Y-%m-%d}",
                    "tag": tag,
                    "home_logo": _espn_logo(h_id) if h_id else "",
                    "away_logo": _espn_logo(a_id) if a_id else "",
                    "home_form": h_form,
                    "away_form": a_form,
                    "odds": odds,
                }

    fetch_day(now)
    today_count = len(rows)
    if today_count < 6:
        tomorrow = now + timedelta(days=1)
        fetch_day(tomorrow, tag="Mâine")

    return rows


# ── Score grading (determinist, fără AI) ────────────────────────────────────

def _espn_score(match_str, date_str):
    """Caută scorul final ESPN pentru un meci după șirul 'Echipa1 - Echipa2'."""
    parts = match_str.split(" - ", 1)
    if len(parts) != 2:
        return None, None
    home_q, away_q = parts[0].strip().lower(), parts[1].strip().lower()
    for code in LEAGUES:
        for event in _espn_events(code, date_str.replace("-", "")):
            try:
                comp = event["competitions"][0]
                competitors = comp["competitors"]
                h = next(x for x in competitors if x["homeAway"] == "home")
                a = next(x for x in competitors if x["homeAway"] == "away")
                if (home_q in h["team"]["displayName"].lower() or
                        h["team"]["displayName"].lower() in home_q) and \
                   (away_q in a["team"]["displayName"].lower() or
                        a["team"]["displayName"].lower() in away_q):
                    state = event.get("status", {}).get("type", {}).get("state", "")
                    if state != "post":
                        return None, None
                    h_score = int(h.get("score", -1))
                    a_score = int(a.get("score", -1))
                    if h_score < 0 or a_score < 0:
                        return None, None
                    return f"{h_score}-{a_score}", (h_score, a_score)
            except (KeyError, StopIteration, ValueError):
                continue
    return None, None


def _check_selection(sel, score_tuple):
    """Verifică dacă selecția a câștigat pe baza scorului final."""
    if score_tuple is None:
        return "pending"
    h, a = score_tuple
    market = (sel.get("market") or "").lower()
    pick = (sel.get("pick") or "").strip()
    total = h + a

    def norm(p):
        return p.strip().upper()

    p = norm(pick)
    # 1X2
    if market in ("1x2", "rezultat final", ""):
        if p == "1":
            return "won" if h > a else "lost"
        if p == "x":
            return "won" if h == a else "lost"
        if p == "2":
            return "won" if a > h else "lost"
    # Dublă șansă
    if "dubl" in market or "double" in market:
        if p == "1X":
            return "won" if h >= a else "lost"
        if p == "X2":
            return "won" if a >= h else "lost"
        if p == "12":
            return "won" if h != a else "lost"
    # Goluri
    if "goluri" in market or "goals" in market or "over" in market or "sub" in market or "under" in market:
        try:
            line = float(re.search(r'[\d.]+', pick).group())
        except (AttributeError, ValueError):
            return "pending"
        if "peste" in pick.lower() or "over" in pick.lower() or p.startswith("O"):
            return "won" if total > line else "lost"
        if "sub" in pick.lower() or "under" in pick.lower() or p.startswith("U"):
            return "won" if total < line else "lost"
    # Ambele marchează
    if "ambele" in market or "btts" in market or "both" in market:
        both = h > 0 and a > 0
        if p in ("DA", "YES", "Y"):
            return "won" if both else "lost"
        if p in ("NU", "NO", "N"):
            return "won" if not both else "lost"
    return "pending"


def grade(days, today):
    """Verifică rezultatele zilelor trecute direct din ESPN, fără AI."""
    cutoff = f"{datetime.fromisoformat(today) - timedelta(days=7):%Y-%m-%d}"
    for d in days:
        if d.get("demo") or d["date"] >= today:
            continue
        for t in d["tickets"]:
            for s in t["selections"]:
                if s["result"] != "pending":
                    continue
                score_str, score_tuple = _espn_score(s["match"], d["date"])
                if score_str:
                    s["result"] = _check_selection(s, score_tuple)
                    s["score"] = score_str
                elif d["date"] < cutoff:
                    s["result"] = "void"
        t["status"] = _ticket_status(t)


def _ticket_status(t):
    r = [s["result"] for s in t["selections"]]
    if "lost" in r:
        return "lost"
    if "pending" in r:
        return "pending"
    if set(r) == {"void"}:
        return "void"
    return "won"


# ── Generate day ─────────────────────────────────────────────────────────────

def generate(now):
    fx = fixtures(now)
    print(f"Meciuri reale găsite: {len(fx)}", file=sys.stderr)

    # Salvează fixtures.json pentru tab-ul Meciuri & Cote
    FIXTURES_OUT.parent.mkdir(parents=True, exist_ok=True)
    FIXTURES_OUT.write_text(json.dumps(fx, ensure_ascii=False, indent=1), "utf-8")

    model_name = "Pollinations AI · gratuit"
    if os.environ.get("GEMINI_API_KEY"):
        model_name = os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash"
    elif os.environ.get("GROQ_API_KEY"):
        model_name = "groq/llama-3.3-70b"
    elif os.environ.get("OPENROUTER_API_KEY"):
        model_name = "openrouter/llama-3.3-70b"

    day = {
        "date": f"{now:%Y-%m-%d}",
        "generated_at": now.isoformat(timespec="seconds"),
        "model": model_name,
        "note": "",
        "tickets": [],
        "sources": [],
    }

    if not fx:
        day["note"] = "Azi nu mai sunt meciuri în ligile urmărite."
        return day

    lst = "\n".join(
        f'{k} | {v["kickoff"]} | {v["league"]} | {v["match"]}'
        + (f' | cote H:{v["odds"].get("home")} X:{v["odds"].get("draw")} A:{v["odds"].get("away")}'
           if v["odds"].get("home") else "")
        for k, v in fx.items()
    )

    prompt = (
        f"Azi este {now:%Y-%m-%d}, ora {now:%H:%M} (România). "
        f"Alege DOAR din aceste meciuri reale, citând id-ul în \"fixture\":\n{lst}\n"
        "Analizează forma recentă, absențe, istoric direct, clasament, motivație și cotele de mai sus.\n"
        "Creează 3 bilete:\n"
        " - \"safe\": 2-3 selecții, cota totală ~2\n"
        " - \"balanced\": 3-4 selecții, ~5\n"
        " - \"ambitious\": 4-6 selecții, ~12\n"
        "Reguli: un singur pariu per meci; piețe: 1X2, Dublă șansă, Goluri peste/sub 2.5, "
        "Ambele marchează; \"confidence\" = probabilitatea ta REALĂ (1-95); "
        "\"odds\" = cotă zecimală reală din lista de mai sus sau estimată dacă nu e disponibilă; "
        "\"odds_estimated\": true dacă nu ai preluat cota din lista de mai sus; "
        "\"reasoning\": 1-2 propoziții cu fapte concrete.\n"
        'Format JSON: {"note":"","tickets":[{"id":"safe","summary":"...","selections":['
        '{"fixture":"f1","market":"Dublă șansă","pick":"1X","odds":1.3,"odds_estimated":false,'
        '"confidence":80,"reasoning":"..."}]}]}'
    )

    data, srcs = ask(prompt)

    tickets = {}
    for t in data.get("tickets", []):
        tid = t.get("id")
        sels = []
        for s in t.get("selections", []):
            try:
                f = fx[s["fixture"]]
                o = dict(
                    id=f"{tid}-{len(sels) + 1}",
                    **{k: f[k] for k in ("match", "league", "kickoff", "date",
                                         "home_logo", "away_logo", "home_form", "away_form", "odds")},
                    market=str(s.get("market", ""))[:40],
                    pick=str(s["pick"]).strip()[:60],
                    odds=round(float(s["odds"]), 2),
                    odds_estimated=bool(s.get("odds_estimated", True)),
                    confidence=max(1, min(95, int(float(s["confidence"])))),
                    reasoning=str(s.get("reasoning", ""))[:400],
                    result="pending",
                    score="",
                )
            except (KeyError, TypeError, ValueError):
                continue
            if o["odds"] >= 1.01 and o["pick"] and all(o["match"] != x["match"] for x in sels):
                sels.append(o)
        if tid in NAMES and sels and tid not in tickets:
            total_odds = 1.0
            prob = 1.0
            for s in sels:
                total_odds *= s["odds"]
                prob *= s["confidence"] / 100
            tickets[tid] = dict(
                id=tid, name=NAMES[tid],
                summary=str(t.get("summary", ""))[:240],
                selections=sels,
                total_odds=round(total_odds, 2),
                probability=round(prob * 100, 1),
                status="pending",
            )

    seen = {}
    for s in srcs:
        seen.setdefault(s["url"], s)
    day.update(
        note=str(data.get("note", ""))[:400],
        tickets=[tickets[k] for k in NAMES if k in tickets],
        sources=list(seen.values())[:8],
    )
    return day


# ── Main ─────────────────────────────────────────────────────────────────────

def main():
    now = datetime.now(TZ)
    today = f"{now:%Y-%m-%d}"
    store = json.loads(DATA.read_text("utf-8")) if DATA.exists() else {"days": []}
    days, err = store["days"], None

    try:
        grade(days, today)
    except Exception as e:
        print("Notarea rezultatelor a eșuat:", e, file=sys.stderr)

    try:
        if os.environ.get("FORCE") == "1" or not any(
            d["date"] == today and not d.get("demo") for d in days
        ):
            days = [generate(now)] + [d for d in days if d["date"] != today and not d.get("demo")]
    except ApiError as e:
        err = e

    store.update(
        days=sorted(days, key=lambda d: d["date"], reverse=True)[:60],
        updated=now.isoformat(timespec="seconds"),
    )
    DATA.parent.mkdir(parents=True, exist_ok=True)
    DATA.write_text(json.dumps(store, ensure_ascii=False, indent=1), "utf-8")
    if err:
        sys.exit(f"Eroare: {err}")


if __name__ == "__main__":
    main()
