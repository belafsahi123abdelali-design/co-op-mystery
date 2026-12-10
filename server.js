const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;
const CHAPTERS = { 1: require("./chapters/chapter1"), 2: require("./chapters/chapter2"), 3: require("./chapters/chapter3"), 4: require("./chapters/chapter4"), 5: require("./chapters/chapter5"), 6: require("./chapters/chapter6") };

// rooms: code -> { players: [{ws, role, name}], chapter: 1, state: {} }
const rooms = new Map();

function makeCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let c = "";
  for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
  return c;
}

function broadcast(room, msgFn) {
  for (const p of room.players) {
    if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msgFn(p)));
  }
}

function sendState(room) {
  const ch = CHAPTERS[room.chapter];
  broadcast(room, (p) => ({
    type: "state",
    chapter: room.chapter,
    chapterName: ch.name,
    view: ch.viewFor(room, p),
    chat: room.chat || [],
    players: room.players.map((x) => ({ role: x.role, name: x.name })),
  }));
}

const server = http.createServer((req, res) => {
  let file = req.url === "/" ? "/index.html" : req.url;
  const fp = path.join(__dirname, "public", file);
  fs.readFile(fp, (err, data) => {
    if (err) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200); res.end(data);
  });
});

const wss = new WebSocket.Server({ server });
wss.on("connection", (ws) => {
  let myRoom = null;
  let myPlayer = null;

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === "create") {
      const code = makeCode();
      const room = { code, players: [], chapter: 1, chat: [] };
      rooms.set(code, room);
      ws.send(JSON.stringify({ type: "created", code }));
      return;
    }

    if (msg.type === "join") {
      const room = rooms.get(msg.code);
      if (!room) { ws.send(JSON.stringify({ type: "error", text: "Room not found" })); return; }
      if (room.players.find((p) => p.role === msg.role)) {
        ws.send(JSON.stringify({ type: "error", text: "Role taken" })); return;
      }
      myPlayer = { ws, role: msg.role, name: msg.name || msg.role };
      room.players.push(myPlayer);
      myRoom = room;
      CHAPTERS[room.chapter].setup(room);
      ws.send(JSON.stringify({ type: "joined", code: msg.code, role: msg.role }));
      sendState(room);
      return;
    }

    if (!myRoom) return;
    const room = myRoom;
    const ch = CHAPTERS[room.chapter];

    if (msg.type === "action") {
      if (msg.action.type === "nextChapter" && ch.checkWin(room) && CHAPTERS[room.chapter + 1]) {
        room.chapter += 1;
        CHAPTERS[room.chapter].setup(room);
        room.chat.push({ from: "system", text: "Moving to chapter " + room.chapter });
      } else {
        ch.handleAction(room, myPlayer, msg.action);
        if (ch.checkWin(room)) {
          room.chat.push({ from: "system", text: "Chapter complete! Click 'Next Chapter'." });
        }
      }
      sendState(room);
    }

    if (msg.type === "chat") {
      room.chat.push({ from: myPlayer.name, text: msg.text });
      // Rift: city sometimes sends a fake message
      if (Math.random() < 0.25) {
        const fakeFrom = room.players[Math.floor(Math.random() * room.players.length)].name;
        room.chat.push({ from: fakeFrom, text: "(whisper) don't trust the colors..." });
      }
      sendState(room);
    }
  });

  ws.on("close", () => {
    if (myRoom && myPlayer) {
      myRoom.players = myRoom.players.filter((p) => p !== myPlayer);
    }
  });
});

server.listen(PORT, () => console.log("Server running on http://localhost:" + PORT));
