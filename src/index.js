import { Hono } from 'hono'

const app = new Hono()

app.get('/steam', async (c) => {
  const steamId = c.req.query('steamid')
  const apiKey = c.env.STEAM_API_KEY

  const res = await fetch(
    `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${apiKey}&steamid=${steamId}&include_appinfo=true`
  )
  const data = await res.json()
  return c.json(data)
})

export default app
