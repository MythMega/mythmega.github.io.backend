export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    console.log("Path:", url.pathname);

    if (url.pathname === "/steam") {
      const steamId = url.searchParams.get("steamid");
      const apiKey = env.STEAM_API_KEY;
        console.log("SteamID:", steamId);
        console.log("API Key:", apiKey);
      console.log("SteamID:", steamId);
      console.log("API Key:", apiKey);

      if (!steamId || !apiKey) {
        return new Response(JSON.stringify({ error: "Missing parameters" }), {
          status: 400,
          headers: { "Content-Type": "application/json" }
        });
      }

      try {
        const apiUrl = `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${apiKey}&steamid=${steamId}&include_appinfo=true`;
        const res = await fetch(apiUrl);
        const data = await res.json();
        return new Response(JSON.stringify(data), {
          headers: { "Content-Type": "application/json" }
        });
      } catch (err) {
        console.error("Fetch error:", err);
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    return new Response("OK");
  }
};
