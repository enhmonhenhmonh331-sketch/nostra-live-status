// NOSTRA live server checker.
//
// The site runs on Cloudflare Workers, which cannot open the UDP socket that
// the Source A2S query needs. This small script does the query from a normal
// machine (here: a GitHub Actions runner) and pushes the answer to
// POST /api/servers/live-push, guarded by SYNC_TOKEN.
//
// It never invents a status: if the game server does not answer, `online:false`
// is sent, and the site shows «МЭДЭЭЛЭЛГҮЙ».
import dgram from "node:dgram";

const SITE = String(process.env.SITE_URL || "").replace(/\/+$/, "");
const TOKEN = String(process.env.SYNC_TOKEN || "").trim();
const HOST = String(process.env.GAME_HOST || "").trim();
const PORT = Number(process.env.GAME_PORT || 27051);
const INTERVAL_MS = Math.max(5, Number(process.env.PUSH_SECONDS || 10)) * 1000;
const RUN_MINUTES = Math.max(1, Number(process.env.RUN_MINUTES || 340));

const HDR = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const INFO = Buffer.concat([HDR, Buffer.from([0x54]), Buffer.from("Source Engine Query\0", "ascii")]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ask(payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket("udp4");
    let done = false;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock.close(); } catch {}
      if (err) reject(err); else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error("timeout")), timeoutMs);
    sock.on("error", (err) => finish(err));
    sock.on("message", (msg) => finish(null, msg));
    sock.send(payload, 0, payload.length, PORT, HOST, (err) => { if (err) finish(err); });
  });
}

function readInfo(buf) {
  let i = 4;
  const type = buf[i++];
  if (type !== 0x49) return null;
  i++;
  const cstr = () => {
    const end = buf.indexOf(0, i);
    const s = buf.subarray(i, end === -1 ? buf.length : end).toString("utf8");
    i = end === -1 ? buf.length : end + 1;
    return s;
  };
  const name = cstr();
  const map = cstr();
  cstr();
  cstr();
  i += 2;
  const players = buf[i++];
  const maxPlayers = buf[i++];
  return { name, map, players, maxPlayers };
}

async function queryInfo() {
  let reply = await ask(INFO, 3500);
  if (reply.length > 4 && reply[4] === 0x41) {
    const challenge = reply.subarray(5, 9);
    reply = await ask(Buffer.concat([INFO, challenge]), 3500);
  }
  const info = readInfo(reply);
  if (!info) throw new Error("unexpected reply");
  return info;
}

async function push(body) {
  const res = await fetch(`${SITE}/api/servers/live-push`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-sync-token": TOKEN },
    body: JSON.stringify({ ip: HOST, port: PORT, ...body }),
  });
  const text = await res.text();
  console.log(new Date().toISOString(), res.status, text.slice(0, 180));
  return res.ok;
}

const stopAt = Date.now() + RUN_MINUTES * 60000;
console.log(`live checker · ${HOST}:${PORT} → ${SITE} · every ${INTERVAL_MS / 1000}s for ${RUN_MINUTES} min`);

while (Date.now() < stopAt) {
  try {
    const info = await queryInfo();
    await push({ online: true, map: info.map, players: info.players, maxPlayers: info.maxPlayers, name: info.name });
  } catch (error) {
    console.log(new Date().toISOString(), "no answer:", String(error.message || error));
    await push({ online: false });
  }
  await sleep(INTERVAL_MS);
}
console.log("run window finished");
