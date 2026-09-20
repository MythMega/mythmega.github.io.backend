export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/steam") {
      const steamId = url.searchParams.get("steamid");
      const apiKey = env.STEAM_API_KEY;

      if (!steamId) {
        return new Response(JSON.stringify({ error: "Missing steamid" }), {
          status: 400,
          headers: { "Content-Type": "application/json" }
        });
      }

      const apiUrl =
        `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/` +
        `?key=${apiKey}&steamid=${steamId}&include_appinfo=true`;

      const res = await fetch(apiUrl);
      const data = await res.json();

      return new Response(JSON.stringify(data), {
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response("OK");
  }
};
