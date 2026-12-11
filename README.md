# NOSTRA live status

Queries the NOSTRA CS2 server over A2S (UDP) and pushes the answer to the site:
`POST /api/servers/live-push`.

The site runs on Cloudflare Workers, which cannot open a UDP socket, so this one
small job does the query. No computer, VPS or installed program is needed.

- Game server: `103.165.46.134:27051`
- Push every 10 seconds, one run covers ~5h40m
- Scheduled every 4 hours, so a next run is always queued
- Secret `SYNC_TOKEN` = the site's sync token (never in the code)

If the game server does not answer, `online:false` is sent and the site shows
«МЭДЭЭЛЭЛГҮЙ» — the site never invents a LIVE state.
