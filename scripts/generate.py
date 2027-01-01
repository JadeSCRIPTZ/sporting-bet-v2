#!/usr/bin/env python3
"""Sporting BET: generează biletele zilei din meciuri și cote reale (ESPN) cu AI gratuit.

Furnizori AI suportați (în ordine automată):
  1. Gemini (Google AI Studio) -- dacă există GEMINI_API_KEY
  2. Groq -- dacă există GROQ_API_KEY
  3. OpenRouter -- dacă există OPENROUTER_API_KEY
  4. Pollinations.ai (gratuit, fără cheie API) -- implicit când nu există cheie
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data" / "days.json"
FIXTURES_OUT = ROOT / "docs" / "data" / "fixtures.json"
TZ = ZoneInfo("Europe/Bucharest")

NAMES = {"safe": "Sigur", "balanced": "Echilibrat", "ambitious": "Ambițios"}
SYSTEM = (
    "Ești analist de fotbal profesionist. Răspunzi DOAR cu JSON valid, în limba română, "
    "fără markdown și fără text în afara obiectului JSON. "
    "Folosești STRICT meciurile, formele și cotele primite. Ești realist despre incertitudine și nu promiți câștiguri."
)
UA = "Mozilla/5.0 (compatible; SportingBET/2.0; +https://github.com/JadeSCRIPTZ/sporting-bet)"

LEAGUES = {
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
}

TOP_KEYWORDS = (
    "Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1",
    "Champions", "Europa", "Conference", "Eredivisie", "Primeira",
    "Liga Portugal", "Romanian", "SuperLiga", "Super Lig", "Süper Lig",
    "Championship", "Scottish Premiership", "Pro League",
)


class ApiError(RuntimeError):
    pass


def deep_get(obj, *keys, default=None):
    cur = obj
    for k in keys:
        if not isinstance(cur, dict):
            return default
        cur = cur.get(k)
        if cur is None:
            return default
    return cur


def american_to_decimal(raw) -> float | None:
    """Convertește cote americane (ex: -120, +250, EVEN) în cote europene zecimale."""
    if raw is None:
        return None
    s = str(raw).strip().upper()
    if s in ("EVEN", "EV"):
        return 2.0
    try:
        val = float(s.replace("+", ""))
    except ValueError:
        return None
    if val == 0:
        return None
    dec = (val / 100.0 + 1.0) if val > 0 else (100.0 / abs(val) + 1.0)
    return round(dec, 2) if 1.01 <= dec <= 100.0 else None


def derive_double_chance(odds_1: float | None, odds_x: float | None, odds_2: float | None) -> dict:
    """Calculează cote orientative pentru șansă dublă din cotele reale 1X2."""
    if not (odds_1 and odds_x and odds_2):
        return {}
    p1, px, p2 = 1 / odds_1, 1 / odds_x, 1 / odds_2
    s = p1 + px + p2
    if s <= 0:
        return {}
    margin = max(1.03, min(1.12, s))
    out = {}
    for label, p in (("1X", (p1 + px) / s), ("X2", (px + p2) / s), ("12", (p1 + p2) / s)):
        if p > 0:
            dc = round(max(1.02, 1 / (p * margin)), 2)
            out[label] = dc
    return out


def http_json(url: str, body: dict | None = None, headers: dict | None = None, timeout: int = 120, retries: int = 3):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    hdr = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": UA,
        **(headers or {}),
    }
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, data=data, headers=hdr)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read().decode("utf-8", "replace")
                return json.loads(raw)
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")[:400]
            if e.code in (402, 429, 500, 502, 503, 504) and attempt < retries - 1:
                ra = e.headers.get("Retry-After")
                wait = int(ra) if ra and ra.isdigit() else (20 * (attempt + 1) if e.code in (402, 429) else 8 * (attempt + 1))
                wait = min(wait, 60)
                print(f"HTTP {e.code} la {url.split('/')[2]}, aștept {wait}s (încercarea {attempt + 1}/{retries})...", file=sys.stderr)
                time.sleep(wait)
                continue
            raise ApiError(f"HTTP {e.code}: {msg}")
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            if attempt < retries - 1:
                time.sleep(6 * (attempt + 1))
                continue
            raise ApiError(str(e))
    raise ApiError("Număr maxim de reîncercări depășit.")


def extract_json(text: str) -> dict:
    """Extrage primul obiect JSON valid dintr-un text (chiar dacă are ```json ... ```)."""
    if not text:
        raise ValueError("Răspuns gol.")
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.IGNORECASE | re.MULTILINE)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("Nu am găsit obiect JSON în răspuns.")
    return json.loads(cleaned[start : end + 1])


def ask_gemini(prompt: str, use_search: bool = True) -> tuple[dict, list[dict], str]:
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise ApiError("GEMINI_API_KEY lipsește.")
    model = os.environ.get("GEMINI_MODEL", "").strip() or "gemini-2.5-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body: dict = {
        "systemInstruction": {"parts": [{"text": SYSTEM}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.3},
    }
    if use_search:
        body["tools"] = [{"google_search": {}}]
    else:
        body["generationConfig"]["responseMimeType"] = "application/json"

    res = http_json(url, body, {"x-goog-api-key": key}, retries=2)
    cand = (res.get("candidates") or [{}])[0]
    text = "".join(p.get("text", "") for p in cand.get("content", {}).get("parts", []))
    srcs = [
        {"title": c["web"].get("title", ""), "url": c["web"]["uri"]}
        for c in deep_get(cand, "groundingMetadata", "groundingChunks", default=[])
        if deep_get(c, "web", "uri")
    ]
    label = f"{model}" + (" + Google Search" if use_search else "")
    return extract_json(text), srcs, label


def ask_openai_compat(url: str, model: str, prompt: str, headers: dict | None = None, json_mode: bool = True, provider_label: str = "") -> tuple[dict, list[dict], str]:
    body: dict = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
    }
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    res = http_json(url, body, headers, timeout=120, retries=3)
    choices = res.get("choices") or []
    text = deep_get(choices[0], "message", "content", default="") if choices else ""
    actual_model = res.get("model") or model
    return extract_json(text), [], f"{provider_label} ({actual_model})" if provider_label else actual_model


def ask_groq(prompt: str) -> tuple[dict, list[dict], str]:
    key = os.environ.get("GROQ_API_KEY", "").strip()
    if not key:
        raise ApiError("GROQ_API_KEY lipsește.")
    model = os.environ.get("GROQ_MODEL", "").strip() or "llama-3.3-70b-versatile"
    return ask_openai_compat(
        "https://api.groq.com/openai/v1/chat/completions",
        model,
        prompt,
        {"Authorization": f"Bearer {key}"},
        json_mode=True,
        provider_label="Groq",
    )


def ask_openrouter(prompt: str) -> tuple[dict, list[dict], str]:
    key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not key:
        raise ApiError("OPENROUTER_API_KEY lipsește.")
    model = os.environ.get("OPENROUTER_MODEL", "").strip() or "meta-llama/llama-3.3-70b-instruct:free"
    return ask_openai_compat(
        "https://openrouter.ai/api/v1/chat/completions",
        model,
        prompt,
        {
            "Authorization": f"Bearer {key}",
            "HTTP-Referer": "https://github.com/JadeSCRIPTZ/sporting-bet",
            "X-Title": "Sporting BET",
        },
        json_mode=False,
        provider_label="OpenRouter",
    )


def ask_pollinations(prompt: str) -> tuple[dict, list[dict], str]:
    """API AI gratuit fără cheie (Pollinations.ai anonymous tier)."""
    model = os.environ.get("POLLINATIONS_MODEL", "").strip() or "openai-fast"
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
        "jsonMode": True,
    }
    res = http_json("https://text.pollinations.ai/openai", body, timeout=150, retries=3)
    choices = res.get("choices") or []
    text = deep_get(choices[0], "message", "content", default="") if choices else ""
    actual = res.get("model") or model
    return extract_json(text), [], f"Pollinations AI · gratuit ({actual})"


def ask_pollinations_model(prompt: str, model: str, label: str) -> tuple[dict, list[dict], str]:
    """Pollinations cu model specificat."""
    m = os.environ.get("POLLINATIONS_MODEL", "").strip() or model
    body = {
        "model": m,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.3,
        "jsonMode": True,
    }
    res = http_json("https://text.pollinations.ai/openai", body, timeout=150, retries=3)
    choices = res.get("choices") or []
    text = deep_get(choices[0], "message", "content", default="") if choices else ""
    actual = res.get("model") or m
    return extract_json(text), [], f"{label} ({actual})"


def ask(prompt: str) -> tuple[dict, list[dict], str]:
    """Incearca furnizorii AI gratuti in ordine (toti fara cheie API)."""
    providers = [
        lambda: ask_pollinations_model(prompt, "openai-fast", "Pollinations Fast"),
        lambda: ask_pollinations_model(prompt, "openai", "Pollinations Deep"),
        lambda: ask_pollinations_model(prompt, "llama", "Llama 3 gratuit"),
        lambda: ask_pollinations_model(prompt, "deepseek", "DeepSeek gratuit"),
        lambda: ask_pollinations_model(prompt, "mistral", "Mistral gratuit"),
    ]
    errors = []
    for fn in providers:
        for parse_try in range(2):
            try:
                return fn()
            except ValueError as e:
                errors.append(f"JSON invalid: {e}")
                if parse_try == 0:
                    time.sleep(5)
                    continue
            except ApiError as e:
                errors.append(str(e))
                print("Furnizor indisponibil, incerc urmatorul:", e, file=sys.stderr)
                break
    raise ApiError(" | ".join(errors) or "Niciun furnizor AI gratuit nu a raspuns.")


def parse_espn_odds(comp: dict) -> dict:
    raw_list = [o for o in (comp.get("odds") or []) if isinstance(o, dict)]
    if not raw_list:
        return {}
    o = raw_list[0]
    ml = o.get("moneyline") or {}
    tot = o.get("total") or {}
    o1 = american_to_decimal(deep_get(ml, "home", "close", "odds") or deep_get(ml, "home", "open", "odds"))
    ox = american_to_decimal(deep_get(ml, "draw", "close", "odds") or deep_get(ml, "draw", "open", "odds"))
    o2 = american_to_decimal(deep_get(ml, "away", "close", "odds") or deep_get(ml, "away", "open", "odds"))
    over = american_to_decimal(deep_get(tot, "over", "close", "odds") or deep_get(tot, "over", "open", "odds"))
    under = american_to_decimal(deep_get(tot, "under", "close", "odds") or deep_get(tot, "under", "open", "odds"))
    line = o.get("overUnder")
    out = {}
    if o1:
        out["1"] = o1
    if ox:
        out["X"] = ox
    if o2:
        out["2"] = o2
    out.update(derive_double_chance(o1, ox, o2))
    if line == 2.5 or line == "2.5" or line is None:
        if over:
            out["O2.5"] = over
        if under:
            out["U2.5"] = under
    provider = deep_get(o, "provider", "displayName") or deep_get(o, "provider", "name") or "ESPN"
    if out:
        out["provider"] = provider
    return out


def fetch_espn_day(target_date, now: datetime) -> list[tuple[datetime, dict]]:
    rows = []
    date_param = f"{target_date:%Y%m%d}"
    for code, name in LEAGUES.items():
        url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{code}/scoreboard?dates={date_param}"
        try:
            res = http_json(url, timeout=18, retries=2)
        except ApiError:
            continue
        for e in res.get("events") or []:
            try:
                state = deep_get(e, "status", "type", "state")
                if state != "pre":
                    continue
                comp = e["competitions"][0]
                comps = comp["competitors"]
                home_c = next(x for x in comps if x.get("homeAway") == "home")
                away_c = next(x for x in comps if x.get("homeAway") == "away")
                t = datetime.fromisoformat(e["date"].replace("Z", "+00:00")).astimezone(TZ)
                if t <= now:
                    continue
                home_name = home_c["team"]["displayName"]
                away_name = away_c["team"]["displayName"]
                odds = parse_espn_odds(comp)
                item = {
                    "event_id": str(e.get("id", "")),
                    "league_code": code,
                    "league": name,
                    "match_date": f"{t:%Y-%m-%d}",
                    "kickoff": f"{t:%H:%M}",
                    "kickoff_iso": t.isoformat(timespec="seconds"),
                    "match": f"{home_name} - {away_name}",
                    "home": home_name,
                    "away": away_name,
                    "home_logo": home_c["team"].get("logo", ""),
                    "away_logo": away_c["team"].get("logo", ""),
                    "home_form": str(home_c.get("form", "") or "")[-5:],
                    "away_form": str(away_c.get("form", "") or "")[-5:],
                    "home_record": deep_get(home_c.get("records", [{}])[0] if home_c.get("records") else {}, "summary", default=""),
                    "away_record": deep_get(away_c.get("records", [{}])[0] if away_c.get("records") else {}, "summary", default=""),
                    "venue": deep_get(comp, "venue", "fullName", default=""),
                    "odds": odds,
                    "source": "ESPN",
                }
                rows.append((t, item))
            except (KeyError, StopIteration, ValueError, IndexError, TypeError):
                continue
    return rows


def fetch_sportsdb(target_date, now: datetime) -> list[tuple[datetime, dict]]:
    """Sursă de rezervă gratuită: TheSportsDB (cheia publică 3)."""
    try:
        res = http_json(f"https://www.thesportsdb.com/api/v1/json/3/eventsday.php?d={target_date:%Y-%m-%d}&s=Soccer", timeout=20, retries=2)
    except ApiError:
        return []
    rows = []
    for e in res.get("events") or []:
        try:
            t_str = (e.get("strTime") or "")[:8]
            if len(t_str) < 5:
                continue
            t = datetime.fromisoformat(f'{e["dateEvent"]}T{t_str}+00:00').astimezone(TZ)
            if t <= now:
                continue
            home = e["strHomeTeam"]
            away = e["strAwayTeam"]
            rows.append((t, {
                "event_id": str(e.get("idEvent", "")),
                "league_code": "",
                "league": e.get("strLeague", "Fotbal"),
                "match_date": f"{t:%Y-%m-%d}",
                "kickoff": f"{t:%H:%M}",
                "kickoff_iso": t.isoformat(timespec="seconds"),
                "match": f"{home} - {away}",
                "home": home,
                "away": away,
                "home_logo": e.get("strHomeTeamBadge") or "",
                "away_logo": e.get("strAwayTeamBadge") or "",
                "home_form": "",
                "away_form": "",
                "home_record": "",
                "away_record": "",
                "venue": e.get("strVenue") or "",
                "odds": {},
                "source": "TheSportsDB",
            }))
        except (KeyError, TypeError, ValueError):
            continue
    top = [r for r in rows if any(k in r[1]["league"] for k in TOP_KEYWORDS)]
    return (top if len(top) >= 5 else rows)[:40]


def fetch_fixtures(now: datetime) -> tuple[dict[str, dict], bool]:
    """Returnează meciurile reale rămase azi; dacă sunt <6, include și meciurile de mâine."""
    today_rows = fetch_espn_day(now.date(), now)
    includes_tomorrow = False
    if len(today_rows) < 6:
        tomorrow_rows = fetch_espn_day((now + timedelta(days=1)).date(), now)
        if tomorrow_rows:
            today_rows.extend(tomorrow_rows)
            includes_tomorrow = True
    if not today_rows:
        today_rows = fetch_sportsdb(now.date(), now)
        if len(today_rows) < 6:
            tmr = fetch_sportsdb((now + timedelta(days=1)).date(), now)
            if tmr:
                today_rows.extend(tmr)
                includes_tomorrow = True

    # Prioritizăm meciurile cu cote reale, sortate cronologic, limitate la 32 pentru prompt compact
    today_rows.sort(key=lambda x: (x[0], 0 if x[1].get("odds") else 1))
    seen_matches = set()
    fx = {}
    for _, item in today_rows:
        key = (item["match_date"], item["match"])
        if key in seen_matches:
            continue
        seen_matches.add(key)
        fid = f"f{len(fx) + 1}"
        fx[fid] = item
        if len(fx) >= 40:
            break
    return fx, includes_tomorrow


def resolve_real_odds(fixture: dict, market: str, pick: str, ai_odds: float) -> tuple[float, bool]:
    """Dacă meciul are cote reale de la ESPN/DraftKings pentru acest pick, le folosește pe cele reale."""
    odds = fixture.get("odds") or {}
    if not odds:
        return round(ai_odds, 2), True
    p = pick.strip().upper().replace(" ", "")
    m = market.strip().lower()
    mapping = None
    if p in ("1", "HOME", "GAZDĂ", "GAZDE") or (("1x2" in m or "rezultat" in m or "solist" in m) and fixture["home"].upper() in pick.upper()):
        mapping = "1"
    elif p in ("X", "EGAL", "DRAW"):
        mapping = "X"
    elif p in ("2", "AWAY", "OASPEȚI", "OASPETE") or (("1x2" in m or "rezultat" in m or "solist" in m) and fixture["away"].upper() in pick.upper()):
        mapping = "2"
    elif p == "1X":
        mapping = "1X"
    elif p == "X2":
        mapping = "X2"
    elif p == "12":
        mapping = "12"
    elif any(k in p for k in ("PESTE2.5", "OVER2.5", "+2.5", "O2.5", "P2.5")):
        mapping = "O2.5"
    elif any(k in p for k in ("SUB2.5", "UNDER2.5", "-2.5", "U2.5", "S2.5")):
        mapping = "U2.5"

    if mapping and mapping in odds:
        val = float(odds[mapping])
        estimated = mapping in ("1X", "X2", "12")
        return round(val, 2), estimated
    return round(ai_odds, 2), True


def normalize_market_display(market: str, pick: str) -> str:
    p = pick.strip().upper()
    if any(k in p for k in ("PESTE 2.5", "SUB 2.5", "OVER 2.5", "UNDER 2.5", "PESTE 1.5", "SUB 3.5")):
        return "Goluri"
    if p in ("1X", "X2", "12"):
        return "Dublă șansă"
    if p in ("1", "X", "2"):
        return "1X2"
    if p in ("GG", "NG"):
        return "Ambele marchează"
    return market or "Pariu"


def format_fixture_line(fid: str, v: dict, today_str: str) -> str:
    tag = "Azi" if v["match_date"] == today_str else f"Mâine ({v['match_date']})"
    stats = []
    if v.get("home_record"):
        stats.append(f"Bilanț {v['home']}: {v['home_record']}")
    if v.get("away_record"):
        stats.append(f"Bilanț {v['away']}: {v['away_record']}")
    if v.get("home_form"):
        stats.append(f"Formă {v['home']}: {v['home_form']}")
    if v.get("away_form"):
        stats.append(f"Formă {v['away']}: {v['away_form']}")
    odds = v.get("odds") or {}
    odds_parts = [f"{k}={odds[k]}" for k in ("1", "X", "2", "1X", "X2", "12", "O2.5", "U2.5") if k in odds]
    odds_str = f" | Cote: {', '.join(odds_parts)}" if odds_parts else ""
    stats_str = f" | {'; '.join(stats)}" if stats else ""
    return f"{fid} | {tag} {v['kickoff']} | {v['league']} | {v['match']}{stats_str}{odds_str}"


def normalize_pick_display(market: str, pick: str) -> str:
    p = pick.strip()
    if p.upper() in ("O2.5", "OVER 2.5", "+2.5", "P2.5"):
        return "Peste 2.5 goluri"
    if p.upper() in ("U2.5", "UNDER 2.5", "-2.5", "S2.5"):
        return "Sub 2.5 goluri"
    return p


def generate(now: datetime) -> tuple[dict, dict]:
    today_str = f"{now:%Y-%m-%d}"
    fx, includes_tomorrow = fetch_fixtures(now)
    print(f"Meciuri reale găsite: {len(fx)} (include mâine: {includes_tomorrow})")

    fixtures_payload = {
        "updated": now.isoformat(timespec="seconds"),
        "date": today_str,
        "includes_tomorrow": includes_tomorrow,
        "matches": list(fx.values()),
    }

    day = {
        "date": today_str,
        "generated_at": now.isoformat(timespec="seconds"),
        "model": "",
        "provider": "",
        "includes_tomorrow": includes_tomorrow,
        "note": "",
        "tickets": [],
        "sources": [{"title": "ESPN Soccer API", "url": "https://www.espn.com/soccer/scoreboard"}],
    }
    if not fx:
        day["note"] = "Nu sunt meciuri programate în ligile urmărite pentru azi și mâine."
        return day, fixtures_payload

    # Trimitem maximum 26 de meciuri la AI ca promptul să fie rapid și precis
    prompt_items = list(fx.items())[:26]
    lst = "\n".join(format_fixture_line(k, v, today_str) for k, v in prompt_items)

    prompt = f"""Azi este {today_str}, ora {now:%H:%M} (România).
Mai jos ai meciuri reale cu bilanț sezon (W-D-L), formă recentă (ultimele 5 meciuri) și cote reale 1X2 / Peste-Sub 2.5:

{lst}

Creează 3 bilete distincte în română:
- "safe" (Sigur): 2-3 selecții cu risc scăzut, cotă totală țintă ~1.9 - 2.6
- "balanced" (Echilibrat): 3-4 selecții solide, cotă totală țintă ~4.0 - 7.0
- "ambitious" (Ambițios): 4-5 selecții cu valoare bună, cotă totală țintă ~10.0 - 20.0

Reguli stricte:
1. Alege DOAR meciuri din lista de mai sus, folosind exact codul lor în "fixture" (ex: "f1").
2. Un singur pariu per meci în același bilet.
3. Folosește piețe clare și verificabile: "1X2" (pick: "1", "X", "2"), "Dublă șansă" (pick: "1X", "X2", "12"), "Goluri" (pick: "Peste 2.5" sau "Sub 2.5"), "Ambele marchează" (pick: "GG" sau "NG").
4. Preia exact cota din listă dacă există pentru acel pick! Dacă nu există, estimează realist.
5. "confidence" = probabilitatea ta REALĂ în procente (20-88), fără optimism exagerat.
6. "reasoning" = 1-2 propoziții scurte în română care citează concret forma recentă, bilanțul sau cota.
7. "note" = rezumat scurt al rundei (1 propoziție în română).

Returnează DOAR acest JSON:
{{"note":"...","tickets":[{{"id":"safe","summary":"...","selections":[{{"fixture":"f1","market":"Dublă șansă","pick":"1X","odds":1.28,"confidence":76,"reasoning":"..."}}]}}]}}"""

    data, srcs, model_label = ask(prompt)
    day["model"] = model_label
    day["provider"] = model_label.split(" (")[0]

    raw_tickets = data.get("tickets")
    if isinstance(raw_tickets, dict):
        ticket_items = [
            {**v, "id": v.get("id") or k} if isinstance(v, dict) else {"id": k}
            for k, v in raw_tickets.items()
        ]
    elif isinstance(raw_tickets, list):
        ticket_items = [x for x in raw_tickets if isinstance(x, dict)]
    else:
        ticket_items = []

    tickets = {}
    for t in ticket_items:
        tid = str(t.get("id", "")).strip().lower()
        if tid not in NAMES or tid in tickets:
            continue
        sels = []
        raw_sels = t.get("selections") or []
        if not isinstance(raw_sels, list):
            raw_sels = []
        for s in raw_sels:
            if not isinstance(s, dict):
                continue
            try:
                fid = str(s["fixture"]).strip()
                f = fx[fid]
                market = str(s.get("market", "")).strip()[:40]
                raw_pick = str(s.get("pick", "")).strip()[:60]
                ai_odds = float(s.get("odds", 1.5))
                if not raw_pick or ai_odds < 1.01:
                    continue
                real_odds, is_est = resolve_real_odds(f, market, raw_pick, ai_odds)
                conf = max(15, min(90, int(round(float(s.get("confidence", 55))))))
                sel = {
                    "id": f"{tid}-{len(sels) + 1}",
                    "event_id": f.get("event_id", ""),
                    "league_code": f.get("league_code", ""),
                    "match_date": f.get("match_date", today_str),
                    "match": f["match"],
                    "home": f.get("home", ""),
                    "away": f.get("away", ""),
                    "home_logo": f.get("home_logo", ""),
                    "away_logo": f.get("away_logo", ""),
                    "home_form": f.get("home_form", ""),
                    "away_form": f.get("away_form", ""),
                    "home_record": f.get("home_record", ""),
                    "away_record": f.get("away_record", ""),
                    "venue": f.get("venue", ""),
                    "league": f["league"],
                    "kickoff": f["kickoff"],
                    "market": normalize_market_display(market, raw_pick),
                    "pick": normalize_pick_display(market, raw_pick),
                    "odds": real_odds,
                    "odds_estimated": is_est,
                    "odds_source": deep_get(f, "odds", "provider", default="") if not is_est else "",
                    "confidence": conf,
                    "reasoning": str(s.get("reasoning", "")).strip()[:420],
                    "result": "pending",
                    "score": "",
                }
            except (KeyError, TypeError, ValueError):
                continue
            if all(sel["match"] != x["match"] for x in sels):
                sels.append(sel)

        if sels:
            total_odds = 1.0
            prob = 1.0
            for x in sels:
                total_odds *= x["odds"]
                prob *= x["confidence"] / 100.0
            rounded_odds = round(total_odds, 2)
            leagues_uniq = list(dict.fromkeys(x["league"] for x in sels))
            league_txt = ", ".join(leagues_uniq[:3]) + (f" +{len(leagues_uniq) - 3}" if len(leagues_uniq) > 3 else "")
            tier_desc = {"safe": "Risc scăzut", "balanced": "Profil echilibrat", "ambitious": "Cotă ridicată"}[tid]
            summary = f"{len(sels)} selecții · {league_txt}. {tier_desc}, cotă reală combinată {rounded_odds:.2f}."
            tickets[tid] = {
                "id": tid,
                "name": NAMES[tid],
                "summary": summary,
                "selections": sels,
                "total_odds": rounded_odds,
                "probability": round(prob * 100.0, 1),
                "status": "pending",
            }

    seen_src = {s["url"]: s for s in day["sources"]}
    for s in srcs:
        if s.get("url"):
            seen_src.setdefault(s["url"], s)
    if any(not s["odds_estimated"] for t in tickets.values() for s in t["selections"]):
        seen_src.setdefault("https://www.espn.com/soccer/odds", {"title": "ESPN / DraftKings Odds", "url": "https://www.espn.com/soccer/odds"})

    note = str(data.get("note", "")).strip()[:400]
    if includes_tomorrow and "mâine" not in note.lower():
        note = (note + " " if note else "") + "Include și meciuri de mâine pentru o ofertă completă."

    day.update(
        note=note,
        tickets=[tickets[k] for k in NAMES if k in tickets],
        sources=list(seen_src.values())[:8],
    )
    if not day["tickets"]:
        raise ApiError("Modelul AI nu a returnat niciun bilet valid pentru meciurile disponibile.")
    return day, fixtures_payload


def evaluate_pick(market: str, pick: str, home_goals: int, away_goals: int) -> str | None:
    """Evaluează determinist rezultatul unui pariu din scorul final (timp regulamentar)."""
    p = pick.strip().upper()
    m = market.strip().lower()
    total = home_goals + away_goals
    if p in ("1", "HOME") or (("1x2" in m or "solist" in m) and p == "1"):
        return "won" if home_goals > away_goals else "lost"
    if p in ("X", "EGAL", "DRAW"):
        return "won" if home_goals == away_goals else "lost"
    if p in ("2", "AWAY") or (("1x2" in m or "solist" in m) and p == "2"):
        return "won" if away_goals > home_goals else "lost"
    if p == "1X":
        return "won" if home_goals >= away_goals else "lost"
    if p == "X2":
        return "won" if away_goals >= home_goals else "lost"
    if p == "12":
        return "won" if home_goals != away_goals else "lost"
    if "PESTE" in p or "OVER" in p or p.startswith("+"):
        match = re.search(r"(\d+(?:[.,]\d+)?)", p)
        if match:
            line = float(match.group(1).replace(",", "."))
            return "won" if total > line else "lost"
    if "SUB" in p or "UNDER" in p or p.startswith("-"):
        match = re.search(r"(\d+(?:[.,]\d+)?)", p)
        if match:
            line = float(match.group(1).replace(",", "."))
            return "won" if total < line else "lost"
    if p in ("GG", "DA", "BTTS", "AMBELE MARCHEAZĂ") or ("ambele" in m and p in ("GG", "DA", "YES")):
        return "won" if home_goals > 0 and away_goals > 0 else "lost"
    if p in ("NG", "NU", "BTTS NO", "NU MARCHEAZĂ AMBELE") or ("ambele" in m and p in ("NG", "NU", "NO")):
        return "won" if home_goals == 0 or away_goals == 0 else "lost"
    return None


def ticket_status(t: dict) -> str:
    r = [s["result"] for s in t["selections"]]
    if "lost" in r:
        return "lost"
    if "pending" in r:
        return "pending"
    if set(r) == {"void"}:
        return "void"
    return "won"


def grade_from_espn(days: list[dict], today: str):
    """Verifică scorurile finale direct din ESPN API (fără consum AI și 100% precis)."""
    cache: dict[tuple[str, str], dict] = {}
    checked = 0
    for d in days:
        if d.get("demo"):
            continue
        for t in d.get("tickets") or []:
            for s in t.get("selections") or []:
                if s.get("result") != "pending":
                    continue
                mdate = s.get("match_date") or d.get("date", "")
                lcode = s.get("league_code", "")
                eid = str(s.get("event_id", ""))
                if not mdate or not lcode or mdate > today:
                    continue
                key = (lcode, mdate)
                if key not in cache:
                    url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{lcode}/scoreboard?dates={mdate.replace('-', '')}"
                    try:
                        res = http_json(url, timeout=15, retries=2)
                    except ApiError:
                        res = {"events": []}
                    by_id = {}
                    for e in res.get("events") or []:
                        by_id[str(e.get("id", ""))] = e
                    cache[key] = by_id
                ev = cache[key].get(eid)
                if not ev:
                    continue
                state = deep_get(ev, "status", "type", "state", default="")
                name_state = str(deep_get(ev, "status", "type", "name", default="")).upper()
                if "POSTPONED" in name_state or "CANCEL" in name_state:
                    s["result"] = "void"
                    checked += 1
                    continue
                if state != "post":
                    continue
                comps = deep_get(ev, "competitions", default=[{}])
                competitors = comps[0].get("competitors", []) if comps else []
                try:
                    hc = next(x for x in competitors if x.get("homeAway") == "home")
                    ac = next(x for x in competitors if x.get("homeAway") == "away")
                    hg = int(hc["score"])
                    ag = int(ac["score"])
                except (StopIteration, KeyError, TypeError, ValueError):
                    continue
                s["score"] = f"{hg}-{ag}"
                outcome = evaluate_pick(s.get("market", ""), s.get("pick", ""), hg, ag)
                if outcome:
                    s["result"] = outcome
                    checked += 1

    cutoff = f"{datetime.fromisoformat(today) - timedelta(days=7):%Y-%m-%d}"
    for d in days:
        for t in d.get("tickets") or []:
            for s in t.get("selections") or []:
                if s.get("result") == "pending" and d.get("date", "") < cutoff and not d.get("demo"):
                    s["result"] = "void"
            t["status"] = ticket_status(t)
    if checked:
        print(f"Rezultate actualizate automat din ESPN: {checked}")


def main():
    now = datetime.now(TZ)
    today = f"{now:%Y-%m-%d}"
    store = json.loads(DATA.read_text("utf-8")) if DATA.exists() else {"days": []}
    days = store.get("days", [])
    err = None

    try:
        grade_from_espn(days, today)
    except Exception as e:
        print("Verificarea scorurilor ESPN a întâmpinat o problemă:", e, file=sys.stderr)

    existing_today = next((d for d in days if d.get("date") == today and not d.get("demo")), None)
    need_generate = (
        os.environ.get("FORCE") == "1"
        or existing_today is None
        or not existing_today.get("tickets")
    )

    if need_generate:
        try:
            new_day, fixtures_payload = generate(now)
            days = [new_day] + [d for d in days if d.get("date") != today and not d.get("demo")]
            FIXTURES_OUT.parent.mkdir(parents=True, exist_ok=True)
            FIXTURES_OUT.write_text(json.dumps(fixtures_payload, ensure_ascii=False, indent=1), "utf-8")
            print(f"Generat cu succes ({len(new_day['tickets'])} bilete) folosind: {new_day['model']}")
        except ApiError as e:
            err = e
            # Salvăm măcar meciurile reale pentru panoul Meciuri & Cote
            try:
                fx, inc_tmr = fetch_fixtures(now)
                FIXTURES_OUT.parent.mkdir(parents=True, exist_ok=True)
                FIXTURES_OUT.write_text(
                    json.dumps(
                        {"updated": now.isoformat(timespec="seconds"), "date": today, "includes_tomorrow": inc_tmr, "matches": list(fx.values())},
                        ensure_ascii=False,
                        indent=1,
                    ),
                    "utf-8",
                )
            except Exception:
                pass
    else:
        # Actualizăm oricum meciurile reale curente
        try:
            fx, inc_tmr = fetch_fixtures(now)
            FIXTURES_OUT.parent.mkdir(parents=True, exist_ok=True)
            FIXTURES_OUT.write_text(
                json.dumps(
                    {"updated": now.isoformat(timespec="seconds"), "date": today, "includes_tomorrow": inc_tmr, "matches": list(fx.values())},
                    ensure_ascii=False,
                    indent=1,
                ),
                "utf-8",
            )
        except Exception:
            pass

    store = {
        "updated": now.isoformat(timespec="seconds"),
        "days": sorted(days, key=lambda d: d["date"], reverse=True)[:60],
    }
    DATA.parent.mkdir(parents=True, exist_ok=True)
    DATA.write_text(json.dumps(store, ensure_ascii=False, indent=1), "utf-8")

    if err:
        sys.exit(f"Eroare: {err}")


if __name__ == "__main__":
    main()
