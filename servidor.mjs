// Ejecuta bot.mjs en casa: pregunta a Telegram si hay mensajes (sin abrir puertos)
// y revisa cada minuto si toca enviar un aviso. Los datos van a un archivo SQLite.
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import bot from "./bot.mjs";
import { crearCharla, crearCorreo } from "./extras.mjs";

const token = (process.env.BOT_TOKEN ?? "").trim();
if (!token) {
  console.error("Falta BOT_TOKEN en el archivo .env");
  process.exit(1);
}
const API = `${process.env.TELEGRAM_API ?? "https://api.telegram.org"}/bot${token}`;
const sqlite = new DatabaseSync(process.env.DB_PATH ?? "/datos/habitos.db");

// La misma interfaz que usa bot.mjs para la base de datos.
const DB = {
  prepare(sql) {
    const st = sqlite.prepare(sql);
    let v = [];
    const q = {
      bind: (...args) => ((v = args), q),
      first: async () => st.get(...v) ?? null,
      all: async () => ({ results: st.all(...v) }),
      run: async () => st.run(...v),
    };
    return q;
  },
  batch: async (qs) => { for (const q of qs) await q.run(); },
};
const env = { BOT_TOKEN: token, DB };
env.charlar = crearCharla(DB); // GPT; sin clave, explica cómo activarlo
const correo = crearCorreo(DB); // resumen mensual
env.correo = correo.enviarMes;
const secreto = createHash("sha256").update("webhook:" + token).digest("hex");
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function tg(metodo, datos = {}) {
  const r = await fetch(`${API}/${metodo}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(datos),
    signal: AbortSignal.timeout(65_000),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${metodo}: ${j.description}`);
  return j.result;
}

async function revisar() {
  await bot.scheduled({ scheduledTime: Date.now() }, env).catch((e) => console.error("Aviso:", e.message));
  await correo.revisar(Date.now()).catch((e) => console.error("Correo:", e.message));
}

async function procesar(u) {
  const r = await bot.fetch(new Request("http://local/telegram", {
    method: "POST",
    headers: { "x-telegram-bot-api-secret-token": secreto },
    body: JSON.stringify(u),
  }), env);
  if (!r.ok) throw new Error(`respuesta ${r.status}`);
}

for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { sqlite.close(); process.exit(0); });

await revisar(); // crea las tablas
for (;;) {
  try {
    const yo = await tg("getMe");
    await tg("deleteWebhook");
    await tg("setMyCommands", {
      commands: [
        { command: "hoy", description: "Lo que toca hoy" },
        { command: "ayer", description: "Marcar el día de ayer" },
        { command: "calendario", description: "Tus puntos" },
        { command: "idea", description: "Que GPT te recomiende ejercicio para hoy" },
        { command: "correo", description: "Enviarte ahora cómo va todo" },
        { command: "hora", description: "Cambiar la hora del aviso, por ejemplo /hora 8" },
      ],
    });
    console.log(`Conectado. Abre https://t.me/${yo.username} y pulsa Iniciar.`);
    break;
  } catch (e) {
    console.error("No conecta:", e.message, "Si dice Unauthorized o Not Found, revisa el token. Reintento en 30 s.");
    await esperar(30_000);
  }
}
setInterval(revisar, 60_000);

let offset = 0;
for (;;) {
  try {
    const nuevos = await tg("getUpdates", {
      offset, timeout: 50, allowed_updates: ["message", "callback_query"],
    });
    for (const u of nuevos) {
      offset = u.update_id + 1;
      await procesar(u).catch((e) => console.error("Mensaje:", e.message));
    }
  } catch (e) {
    console.error("Sin conexión con Telegram:", e.message);
    await esperar(5_000);
  }
}
