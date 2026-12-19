# mythmega.github.io.backend

Backend Cloudflare Worker (Hono-free, fetch handler) de **GameChartGussr**.

## Endpoints

### `GET /GCG/steam?steamid=<SteamID64>`

Renvoie la réponse brute de l'API Steam `GetOwnedGames` (jeux possédés,
`playtime_forever` en minutes, `img_icon_url`). Requiert le secret
`STEAM_API_KEY` (`wrangler secret put STEAM_API_KEY`).

### `GET /GCG/twitch?pseudo=<pseudo>&limit=<n>`

Recherche le pseudo sur SullyGnome (`standardsearch`), puis renvoie ses jeux
(`channeltables/games`, période 7300 jours). `limit` : 1 à 200 (défaut 50).

SullyGnome renvoie 403 aux requêtes sortantes des Cloudflare Workers. Le worker
passe donc par le relais `r.jina.ai` (cache edge 10 min). Définissez une clé
API gratuite Jina (`https://jina.ai/reader/`) pour éviter les 429 :

```bash
wrangler secret put JINA_API_KEY
```

### `GET /GCG/twitch?sullyid=<id>&limit=<n>`

Variante sans recherche : renvoie seulement les jeux pour un ID SullyGnome.

Réponse Twitch :

```json
{
  "streamer": { "name": "MythMega", "sullyId": 10763925, "boxArtUrl": "..." },
  "games": [
    {
      "name": "Minecraft",
      "slug": "minecraft",
      "streamTimeMinutes": 1200,
      "boxArtUrl": "https://...-285x380.jpg",
      "rank": 1
    }
  ]
}
```

Toutes les réponses incluent les en-têtes CORS (`Access-Control-Allow-Origin: *`)
et gèrent `OPTIONS`.

## Déploiement

```bash
wrangler deploy
wrangler secret put STEAM_API_KEY
wrangler secret put JINA_API_KEY
```
