// Bot de hábitos para Telegram. Aquí está el plan y todo lo que dice el bot.
// En el homelab lo arranca servidor.mjs; no hace falta tocar nada más que esto.

// ───────── Lo que puedes tocar ─────────
const INICIO = "2026-12-29"; // primer día con avisos
const HORA_AVISO = 8; // hora de Madrid; también se cambia en el chat con /hora 8
const HORA_REPASO = 23; // si a esta hora no has marcado el día, vuelve a preguntar
const SEMANAS = 10; // columnas del calendario

// Lo que GPT sabe de ti cuando le escribes. Añade o quita lo que quieras.
const SOBRE_TI =
  "Hombre de 27 o 28 años, 1,92 m y 110 kg. Ahora busca crear el hábito, sin metas ni fechas; después, " +
  "ganar fuerza y perder grasa poco a poco. Tendinitis rotuliana en las dos rodillas (va y viene), " +
  "comienzo de codo de tenista y de golfista en el brazo derecho, fascitis plantar en los dos pies, " +
  "omóplato alado, algo de escoliosis, alergia y asma. Come lo que cocina su familia: controla cantidades " +
  "y quiere cambiar la comida basura por cosas saciantes con menos calorías.";

const ACTIVACION =
  "Antes de jugar, activación de 5 a 10 min:\n" +
  "• Movilidad suave de tobillos, cadera y hombros, 2 min\n" +
  "• Sentadilla isométrica en la pared, 3 × 30 s\n" +
  "• Saltos progresivos, de menos a más";

const FINDE = {
  titulo: "🏐 Partido o 😌 descanso",
  detalle:
    "Si juegas: activación antes y nada de fuerza hoy.\n" +
    "Si no: descanso. Paseo suave solo si apetece y los pies están bien.",
  finde: true,
};

// Qué hacer los días sin entrenamiento: suave y sin saltos
const BICI = {
  titulo: "🚴 Bici suave, 20 a 30 min",
  detalle:
    "Estática o en llano, sin apretar y con el sillín a una altura cómoda para las rodillas. " +
    "Agarra el manillar sin fuerza, por el codo.",
};
const MOVILIDAD = {
  titulo: "🤸 Movilidad en casa, 15 min",
  detalle:
    "Tobillos, gemelos, cadera, espalda y hombros. Despacio, sin forzar y sin apoyar el peso en las manos.",
};
const PASEO = {
  titulo: "🚶 Caminata llana, 20 a 30 min",
  detalle: "Con buena amortiguación y sin cuestas abajo. Si hoy te duelen los pies, elige otra idea.",
};
const FUERZA = {
  titulo: "💪 Fuerza en casa, 15 min",
  detalle: "La rutina del miércoles, terminando cada serie con margen para 3 o 4 repeticiones más.",
};
const AVISO_ASMA = "Empieza poco a poco. Si sales y hace frío, tápate nariz y boca con un buff, por el asma.";
// La fuerza solo sale el lunes, para no juntarla con la del miércoles ni con el partido.
const ALTERNATIVAS = {
  1: [BICI, FUERZA, MOVILIDAD, PASEO],
  2: [BICI, MOVILIDAD, PASEO],
  4: [BICI, MOVILIDAD, PASEO],
  5: [MOVILIDAD, BICI, PASEO],
};

// 0 = domingo, 1 = lunes … 6 = sábado
const PLAN = {
  1: {
    titulo: "🧗 Escalada moderada",
    detalle:
      "Vías fáciles, sin campus ni agarres muy pequeños.\n" +
      "Baja destrepando o con cuerda, sin saltar al suelo.",
  },
  2: { titulo: "🏐 Voleibol, 21:00 a 22:30", detalle: ACTIVACION },
  3: {
    titulo: "🚶 Caminata y 💪 fuerza",
    detalle:
      "Caminata llana de 20 a 30 min, con buena amortiguación.\n\n" +
      "Fuerza, 15 min:\n" +
      "• Sentadilla isométrica en la pared, 3 a 5 × 30 s\n" +
      "• Talones arriba con los dos pies, 3 × 30 s\n" +
      "• Flexiones en la pared, 2 × 10\n" +
      "• Remo con goma, agarre suave, 2 × 10\n" +
      "• Muñeca con peso muy ligero, extensión y flexión, 2 × 10 cada una\n\n" +
      "Mínimo si va mal el día: 10 min andando y un ejercicio.",
  },
  4: {
    titulo: "🏐 Voleibol, 21:00 a 22:30",
    detalle: ACTIVACION + "\n\nSi las rodillas están cargadas, hoy es el día para saltar menos.",
  },
  5: { titulo: "🏐 Voleibol, 21:00 a 22:30", detalle: ACTIVACION },
  6: FINDE,
  0: FINDE,
};
// ───────────────────────────────────────

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const ESTADOS = {
  hecho: { color: "🟩", texto: "Hecho" },
  partido: { color: "🟩", texto: "Partido jugado" },
  descanso: { color: "🟩", texto: "Descanso cumplido" },
  minimo: { color: "🟨", texto: "Mínimo cumplido" },
  alternativa: { color: "🟩", texto: "Alternativa hecha" },
  sin: { color: "🟦", texto: "Hoy no había entrenamiento" }, // no suma ni rompe la racha
  no: { color: "🟥", texto: "Hoy no" },
};
const CON_DOLOR = ["hecho", "minimo", "partido", "alternativa"];

// ── Fechas (textos AAAA-MM-DD; las cuentas van en UTC para evitar el cambio de hora) ──
const aFecha = (s) => new Date(s + "T00:00:00Z");
const sumar = (s, n) => new Date(aFecha(s).getTime() + n * 864e5).toISOString().slice(0, 10);
const diaSemana = (s) => aFecha(s).getUTCDay();
const lunesDe = (s) => sumar(s, -((diaSemana(s) + 6) % 7));
const corta = (s) => `${+s.slice(8)}/${+s.slice(5, 7)}`;

function ahoraMadrid(ms = Date.now()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Madrid", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return { hoy: `${p.year}-${p.month}-${p.day}`, hora: +p.hour };
}

// ── Base de datos ──
async function preparar(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS dias (fecha TEXT PRIMARY KEY, estado TEXT NOT NULL, dolor INTEGER)"),
    db.prepare("CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)"),
  ]);
}
const leer = async (db, clave) =>
  (await db.prepare("SELECT valor FROM ajustes WHERE clave = ?").bind(clave).first())?.valor ?? null;
const guardar = (db, clave, valor) =>
  db.prepare("INSERT INTO ajustes VALUES (?1, ?2) ON CONFLICT(clave) DO UPDATE SET valor = ?2")
    .bind(clave, String(valor)).run();

async function leerDias(db) {
  const { results } = await db.prepare("SELECT fecha, estado, dolor FROM dias").all();
  return new Map(results.map((d) => [d.fecha, d]));
}

// ── Telegram ──
async function tg(env, metodo, datos) {
  const r = await fetch(`${globalThis.process?.env?.TELEGRAM_API ?? "https://api.telegram.org"}/bot${env.BOT_TOKEN.trim()}/${metodo}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(datos),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`Telegram ${metodo}: ${j.description}`);
  return j.result;
}
const enviar = (env, chat_id, text, teclado) =>
  tg(env, "sendMessage", {
    chat_id, text, parse_mode: "HTML",
    ...(teclado && { reply_markup: { inline_keyboard: teclado } }),
  });

async function secretoWebhook(env) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("webhook:" + env.BOT_TOKEN.trim()));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ── Calendario de puntos ──
function calendario(dias, hoy) {
  const primera = [INICIO, ...dias.keys()].sort()[0];
  const inicio = lunesDe(primera);
  const ultimoInicio = sumar(lunesDe(hoy), -7 * (SEMANAS - 1));
  const desde = ultimoInicio > inicio ? ultimoInicio : inicio;
  const filas = ["L", "M", "X", "J", "V", "S", "D"].map((letra, f) => {
    let fila = `<code>${letra} </code>`;
    for (let c = 0; c < SEMANAS; c++) {
      const fecha = sumar(desde, c * 7 + f);
      const d = dias.get(fecha);
      fila += d ? ESTADOS[d.estado].color : fecha > hoy || fecha < primera ? "▫️" : "⬜";
    }
    return fila;
  });
  const delPlan = [...dias.values()].filter((d) => d.fecha >= INICIO);
  const libres = delPlan.filter((d) => d.estado === "sin").length;
  const bien = delPlan.filter((d) => d.estado !== "no").length - libres;
  let racha = 0;
  let f = dias.has(hoy) ? hoy : sumar(hoy, -1); // hoy sin marcar no rompe la racha
  while (dias.has(f) && dias.get(f).estado !== "no") {
    if (dias.get(f).estado !== "sin") racha++;
    f = sumar(f, -1);
  }
  const pasados = Math.round((aFecha(hoy) - aFecha(INICIO)) / 864e5) + (dias.has(hoy) ? 1 : 0) - libres;
  const total = pasados > 0 ? `\nDías cumplidos: ${bien} de ${pasados}` : "";
  return `<b>Desde el ${corta(desde)}</b>\n${filas.join("\n")}\n\n🔥 Racha: ${racha} ${racha === 1 ? "día" : "días"}${total}`;
}

// ── Mensaje del día ──
function consejo(dolor) {
  if (dolor <= 3) return "Sigue igual. Si mañana te levantas más cargado, afloja en la próxima sesión.";
  if (dolor <= 5) return "En la próxima sesión, menos saltos o vías más fáciles.";
  return "Para esa actividad y consulta con un fisio.";
}

function tarjeta(fecha, dias, hoy, idea = 0, gpt = false) {
  const plan = PLAN[diaSemana(fecha)];
  const d = dias.get(fecha);
  let texto = `<b>${DIAS[diaSemana(fecha)]} ${corta(fecha)}</b>\n<b>${plan.titulo}</b>`;
  const b = (text, valor) => ({ text, callback_data: `e|${fecha}|${valor}` });
  const ideas = ALTERNATIVAS[diaSemana(fecha)];
  if (!d) {
    return {
      texto: `${texto}\n\n${plan.detalle}`,
      teclado: plan.finde
        ? [[b("🏐 Partido jugado", "partido"), b("😌 Descanso", "descanso")], [b("❌ Hoy no", "no")]]
        : [
            [b("✅ Hecho", "hecho"), b("🟡 Mínimo", "minimo"), b("❌ Hoy no", "no")],
            ...(ideas ? [[b("🚫 Hoy no había entrenamiento", "sin")]] : []),
          ],
    };
  }
  texto += `\n\n${ESTADOS[d.estado].color} ${ESTADOS[d.estado].texto}`;
  const cambiar = [{ text: "↩️ Cambiar", callback_data: `c|${fecha}|-` }];
  if (d.estado === "sin" && ideas) {
    const i = idea % ideas.length;
    return {
      texto:
        `${texto}\n\nTe propongo:\n<b>${ideas[i].titulo}</b>\n${ideas[i].detalle}\n\n${AVISO_ASMA}\n\n` +
        "Si prefieres descansar, no marques nada más: tu racha se mantiene.",
      teclado: [
        [b("✅ Alternativa hecha", "alternativa")],
        [{ text: "🔄 Otra idea", callback_data: `i|${fecha}|${(i + 1) % ideas.length}` }, ...cambiar],
        ...(gpt ? [[{ text: "🤖 Que me recomiende GPT", callback_data: `g|${fecha}|-` }]] : []),
      ],
    };
  }
  if (CON_DOLOR.includes(d.estado) && d.dolor === null) {
    const n = (i) => ({ text: String(i), callback_data: `d|${fecha}|${i}` });
    return {
      texto: `${texto}\n\n¿Qué dolor máximo has tenido, de 0 a 10?`,
      teclado: [[0, 1, 2, 3, 4, 5].map(n), [6, 7, 8, 9, 10].map(n), cambiar],
    };
  }
  if (d.dolor !== null) texto += `, dolor ${d.dolor}/10\n${consejo(d.dolor)}`;
  if (d.estado === "no") texto += "\nNo pasa nada, mañana seguimos.";
  return { texto: `${texto}\n\n${calendario(dias, hoy)}`, teclado: [cambiar] };
}

async function enviarDia(env, chat, fecha, hoy, prefijo = "") {
  const t = tarjeta(fecha, await leerDias(env.DB), hoy, 0, env.charlar?.activa);
  await enviar(env, chat, prefijo + t.texto, t.teclado);
}

// ── Lo que escribes o pulsas ──
const AYUDA =
  "/hoy: lo que toca hoy\n/ayer: marcar el día de ayer\n/calendario: tus puntos\n" +
  "/idea: que GPT te recomiende ejercicio para hoy\n/hora 8: cambiar la hora del aviso\n/correo: enviarte ahora cómo va todo\n\n🟩 cumplido  🟨 mínimo  🟥 no  🟦 sin entrenamiento  ⬜ sin marcar";

const pedirIdea = (fecha) =>
  `El ${DIAS[diaSemana(fecha)]} ${fecha} no tengo entrenamiento. Recomiéndame qué ejercicio hacer ese día: ` +
  "una sola propuesta concreta, con duración, pasos y qué hacer si me molesta algo. Ten en cuenta mis lesiones, " +
  "lo que he hecho y el dolor de los últimos días, y lo que me toca al día siguiente.";

async function conversar(env, chat, texto, hoy) {
  await tg(env, "sendChatAction", { chat_id: chat, action: "typing" }).catch(() => {});
  const respuesta = await env.charlar(texto, hoy);
  return enviar(env, chat, respuesta.slice(0, 4000).replace(/&/g, "&amp;").replace(/</g, "&lt;"));
}

async function atenderMensaje(env, m) {
  if (m.chat.type !== "private") return;
  const [cmd, arg] = (m.text ?? "").trim().split(/\s+/);
  let dueno = await leer(env.DB, "chat");
  if (!dueno && cmd === "/start") {
    // El primero que pulsa Iniciar queda como único dueño.
    await env.DB.prepare("INSERT OR IGNORE INTO ajustes VALUES ('chat', ?)").bind(String(m.chat.id)).run();
    dueno = await leer(env.DB, "chat");
  }
  if (dueno !== String(m.chat.id)) return;

  const { hoy } = ahoraMadrid();
  if (cmd === "/start") {
    const hora = (await leer(env.DB, "hora")) ?? HORA_AVISO;
    const cuando = hoy < INICIO ? ` a partir del ${corta(INICIO)}` : "";
    return enviar(env, dueno, `¡Listo! Te escribiré cada día a las ${hora}:00${cuando}.\n\n${AYUDA}`);
  }
  if (cmd === "/hoy") return enviarDia(env, dueno, hoy, hoy);
  if (cmd === "/ayer") return enviarDia(env, dueno, sumar(hoy, -1), hoy);
  if (cmd === "/calendario") return enviar(env, dueno, calendario(await leerDias(env.DB), hoy));
  if (cmd === "/hora") {
    const h = /^\d{1,2}$/.test(arg ?? "") ? +arg : -1;
    if (h < 5 || h > 21) return enviar(env, dueno, "Dime una hora en punto entre 5 y 21, por ejemplo /hora 8");
    await guardar(env.DB, "hora", h);
    return enviar(env, dueno, `Hecho, el aviso llegará a las ${h}:00.`);
  }
  if (cmd === "/correo" && env.correo) return enviar(env, dueno, await env.correo(hoy.slice(0, 7)));
  if (cmd === "/idea" && env.charlar) return conversar(env, dueno, pedirIdea(hoy), hoy);
  if (cmd && !cmd.startsWith("/") && env.charlar) return conversar(env, dueno, m.text.trim(), hoy);
  return enviar(env, dueno, AYUDA);
}

async function atenderBoton(env, q) {
  const dueno = await leer(env.DB, "chat");
  if (!q.message || dueno !== String(q.message.chat.id)) return;
  const [tipo, fecha, valor] = (q.data ?? "").split("|");
  const { hoy } = ahoraMadrid();
  if (tipo === "g") {
    await tg(env, "answerCallbackQuery", { callback_query_id: q.id, text: "Pensando una idea…" }).catch(() => {});
    if (env.charlar) await conversar(env, dueno, pedirIdea(fecha), hoy);
    return;
  }
  if (tipo === "e" && ESTADOS[valor]) {
    await env.DB.prepare(
      "INSERT INTO dias VALUES (?1, ?2, NULL) ON CONFLICT(fecha) DO UPDATE SET estado = ?2, dolor = NULL",
    ).bind(fecha, valor).run();
  } else if (tipo === "d") {
    await env.DB.prepare("UPDATE dias SET dolor = ? WHERE fecha = ?").bind(+valor, fecha).run();
  } else if (tipo === "c") {
    await env.DB.prepare("DELETE FROM dias WHERE fecha = ?").bind(fecha).run();
  }
  const t = tarjeta(fecha, await leerDias(env.DB), hoy, tipo === "i" ? +valor : 0, env.charlar?.activa);
  try {
    await tg(env, "editMessageText", {
      chat_id: q.message.chat.id, message_id: q.message.message_id,
      text: t.texto, parse_mode: "HTML", reply_markup: { inline_keyboard: t.teclado },
    });
  } catch (e) {
    if (!/not modified/.test(e.message)) throw e; // doble pulsación: ya estaba igual
  }
  await tg(env, "answerCallbackQuery", { callback_query_id: q.id }).catch(() => {});
}

// ── Avisos: se ejecuta cada hora y decide según la hora de Madrid ──
async function avisar(env, ms) {
  await preparar(env.DB);
  const chat = await leer(env.DB, "chat");
  const { hoy, hora } = ahoraMadrid(ms);
  if (!chat || hoy < INICIO) return;
  const horaAviso = +((await leer(env.DB, "hora")) ?? HORA_AVISO);
  const marcado = await env.DB.prepare("SELECT 1 FROM dias WHERE fecha = ?").bind(hoy).first();
  if (marcado) return;
  if (hora >= HORA_REPASO) {
    if ((await leer(env.DB, "repaso")) === hoy) return;
    await enviarDia(env, chat, hoy, hoy, "🌙 ¿Cómo ha ido hoy?\n\n");
    await guardar(env.DB, "repaso", hoy);
  } else if (hora >= horaAviso) {
    // Si falló a su hora, lo reintenta en la siguiente.
    if ((await leer(env.DB, "aviso")) === hoy) return;
    await enviarDia(env, chat, hoy, hoy);
    await guardar(env.DB, "aviso", hoy);
  }
}

const pagina = (html, status = 200) =>
  new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Bot de hábitos</title><body style="font:18px system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem">${html}`, {
    status, headers: { "content-type": "text/html; charset=utf-8" },
  });

async function activar(env, origen) {
  if (!env.BOT_TOKEN) return pagina("Falta el secreto <b>BOT_TOKEN</b>.", 500);
  if (!env.DB) return pagina("Falta enlazar la base de datos D1 con el nombre <b>DB</b>.", 500);
  try {
    await preparar(env.DB);
    const yo = await tg(env, "getMe", {});
    await tg(env, "setWebhook", {
      url: `${origen}/telegram`, secret_token: await secretoWebhook(env),
      allowed_updates: ["message", "callback_query"],
    });
    await tg(env, "setMyCommands", {
      commands: [
        { command: "hoy", description: "Lo que toca hoy" },
        { command: "ayer", description: "Marcar el día de ayer" },
        { command: "calendario", description: "Tus puntos" },
        { command: "hora", description: "Cambiar la hora del aviso, por ejemplo /hora 8" },
      ],
    });
    return pagina(`✅ Bot conectado. Abre <a href="https://t.me/${yo.username}">@${yo.username}</a> y pulsa <b>Iniciar</b>.`);
  } catch (e) {
    return pagina(`No se ha podido conectar. ${/Unauthorized|Not Found/.test(e.message) ? "Revisa que <b>BOT_TOKEN</b> esté bien copiado." : "Error: " + e.message.replace(/</g, "&lt;")}`, 500);
  }
}

// Lo usa extras.mjs para la conversación y el correo.
export { PLAN, ALTERNATIVAS, SOBRE_TI, INICIO, ESTADOS, DIAS, ahoraMadrid, leer, guardar, leerDias, sumar, diaSemana };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/activar") return activar(env, url.origin);
    if (url.pathname === "/telegram" && req.method === "POST") {
      if (req.headers.get("x-telegram-bot-api-secret-token") !== (await secretoWebhook(env)))
        return new Response("no", { status: 403 });
      const u = await req.json();
      if (u.callback_query) await atenderBoton(env, u.callback_query);
      else if (u.message) await atenderMensaje(env, u.message);
      return new Response("ok");
    }
    return new Response("Bot de hábitos", { status: 404 });
  },
  async scheduled(evento, env) {
    await avisar(env, evento.scheduledTime);
  },
};
