const $ = (id) => document.getElementById(id);
let token = localStorage.getItem("token") || "";
let me = null;
let currentRoom = null;
let ws = null;
const EMOJIS = ["👍","❤️","😂","🎉","👀","🔥"];

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "content-type": "application/json", authorization: token ? `Bearer ${token}` : "", ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || "Erro");
  return data;
}
function showChat() {
  $("auth").hidden = true; $("chat").hidden = false;
  $("me").textContent = me.username;
  connectWs(); loadRooms();
}
async function loadRooms() {
  const { rooms } = await api("/rooms");
  $("rooms").innerHTML = "";
  for (const r of rooms) {
    const li = document.createElement("li");
    li.textContent = `${r.name}${r.isPrivate ? " 🔒" : ""} (${r.unreadCount} não lidas)`;
    const btn = document.createElement("button"); btn.textContent = "Entrar";
    btn.onclick = () => enterRoom(r);
    li.appendChild(btn); $("rooms").appendChild(li);
  }
}
function connectWs() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?token=${encodeURIComponent(token)}`);
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === "joined") { $("messages").innerHTML = ""; m.messages.forEach(renderMessage); }
    if (m.type === "message") { renderMessage(m.message); markRead(m.message.id); }
    if (m.type === "message_edited" || m.type === "message_deleted") loadHistory();
    if (m.type === "reaction") loadHistory();
    if (m.type === "presence" && m.roomId === currentRoom?.id) {
      $("presence").innerHTML = m.users.map((u) => `<li>${u.username}</li>`).join("");
    }
    if (m.type === "typing" && m.roomId === currentRoom?.id) $("typing").textContent = `${m.username} está digitando...`;
    if (m.type === "typing_stop") $("typing").textContent = "";
    if (m.type === "error") alert(m.message);
  };
}
async function enterRoom(room) {
  await api(`/rooms/${room.id}/join`, { method: "POST" }).catch(() => {});
  currentRoom = room; $("roomTitle").textContent = room.name;
  ws?.send(JSON.stringify({ type: "join", roomId: room.id }));
}
async function loadHistory() {
  if (!currentRoom) return;
  const { messages } = await api(`/rooms/${currentRoom.id}/messages?limit=50`);
  $("messages").innerHTML = ""; messages.forEach(renderMessage);
}
function renderMessage(m) {
  const div = document.createElement("div"); div.className = "msg";
  div.textContent = m.deleted ? `[mensagem removida] — ${m.authorUsername}` : `${m.authorUsername}: ${m.content}${m.edited ? " (editada)" : ""}`;
  const reacts = document.createElement("span");
  reacts.textContent = " " + (m.reactions || []).map((r) => `${r.emoji} ${r.count}`).join(" ");
  div.appendChild(reacts);
  for (const e of EMOJIS) {
    const b = document.createElement("button"); b.textContent = e;
    b.onclick = () => ws?.send(JSON.stringify({ type: "reaction", roomId: m.roomId, messageId: m.id, emoji: e }));
    div.appendChild(b);
  }
  $("messages").appendChild(div);
  $("messages").scrollTop = $("messages").scrollHeight;
}
function markRead(id) { if (currentRoom) ws?.send(JSON.stringify({ type: "read", roomId: currentRoom.id, messageId: id })); }

$("loginBtn").onclick = async () => {
  try { const r = await api("/auth/login", { method: "POST", body: JSON.stringify({ identifier: $("identifier").value, password: $("password").value }) }); token = r.token; me = r.user; localStorage.setItem("token", token); showChat(); }
  catch (e) { $("authError").textContent = e.message; }
};
$("registerBtn").onclick = async () => {
  try { const r = await api("/auth/register", { method: "POST", body: JSON.stringify({ username: $("regUsername").value, email: $("regEmail").value, password: $("regPassword").value }) }); token = r.token; me = r.user; localStorage.setItem("token", token); showChat(); }
  catch (e) { $("authError").textContent = e.message; }
};
$("logoutBtn").onclick = () => { localStorage.removeItem("token"); location.reload(); };
$("createRoomBtn").onclick = async () => { await api("/rooms", { method: "POST", body: JSON.stringify({ name: $("roomName").value, isPrivate: $("roomPrivate").checked }) }); loadRooms(); };
$("sendBtn").onclick = () => { const v = $("messageInput").value.trim(); if (!v || !currentRoom) return; ws.send(JSON.stringify({ type: "message", roomId: currentRoom.id, content: v })); $("messageInput").value = ""; };
$("messageInput").addEventListener("input", () => { if (currentRoom) ws?.send(JSON.stringify({ type: "typing", roomId: currentRoom.id })); });
if (token) { api("/auth/me").then((r) => { me = r.user; showChat(); }).catch(() => {}); }
