app.get('/steam', async (c) => {
  const apiKey = c.env.STEAM_API_KEY
  console.log('API Key:', apiKey)
  const steamId = c.req.query('steamid')

  const res = await fetch(
    `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${apiKey}&steamid=${steamId}&include_appinfo=true`
  )
  const data = await res.json()
  return c.json(data)
})
