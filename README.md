# Sporting BET v2

Bilete de fotbal generate zilnic cu **AI gratuit** (Pollinations AI, anonim, fără cont). Proiect demonstrativ, nu sfat de pariat.

## Ce e nou față de v1

- **AI fără cheie**: Pollinations AI (gratuit, anonim) — funcționează imediat, fără secret GitHub.
- **Fallback AI**: dacă setezi `GEMINI_API_KEY`, `GROQ_API_KEY` sau `OPENROUTER_API_KEY`, scriptul le încearcă în ordine și cade înapoi la Pollinations.
- **15 ligi europene** + Mâine automat când azi sunt sub 6 meciuri.
- **Cote reale DraftKings** (europene zecimale) + 1X/X2/12 orientativ.
- **Verificare scoruri determinist** din ESPN, fără consum AI.
- **Look nou dark sportiv**: paletă slate/emerald/amber, bilete tip chitanță, logo-uri echipe, indicatori de formă (V/E/Î).
- **Tab Meciuri & Cote** cu filtrare și constructor „Biletul meu".
- **Tab Istoric & Rată** cu KPI-uri, grafic și jurnal.
- **Drawer Generează**: alegi providerul (Pollinations implicit, sau Gemini/Groq/OpenRouter cu cheie proprie salvată în localStorage).

## Pornire rapidă

1. Fork / clonează repo-ul.
2. Settings → Pages → Source: `main`, folder `/docs`.
3. Actions → Sporting BET v2 → Run workflow.

Rulează singur în fiecare zi la **06:30 UTC**. Fără niciun secret GitHub nu funcționează complet; Pollinations AI e singurul provider implicit.

### Opțional: chei AI mai puternice

| Secret GitHub | Provider |
|---|---|
| `GEMINI_API_KEY` | Gemini 2.5 Flash (cu Google Search grounding) |
| `GROQ_API_KEY` | Groq LLaMA 3.3 70B |
| `OPENROUTER_API_KEY` | OpenRouter LLaMA 3.3 70B |

Dacă niciun secret nu e setat, scriptul folosește Pollinations AI gratuit.

---

18+. Pariurile pot crea dependență.
