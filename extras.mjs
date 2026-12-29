// Dos añadidos opcionales: conversar con GPT y el resumen mensual por correo.
import tls from "node:tls";
import {
  PLAN, ALTERNATIVAS, SOBRE_TI, INICIO, ESTADOS, DIAS,
  ahoraMadrid, leer, guardar, leerDias, sumar, diaSemana,
} from "./bot.mjs";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const linea = (d) =>
  `${d.fecha} ${DIAS[diaSemana(d.fecha)]}, ${PLAN[diaSemana(d.fecha)].titulo}: ${ESTADOS[d.estado].texto}` +
  (d.dolor === null ? "" : `, dolor ${d.dolor}/10`);

// ───────── GPT ─────────
function instrucciones(dias, hoy) {
  const semana = [1, 2, 3, 4, 5, 6, 0].map((n) => `${DIAS[n]}: ${PLAN[n].titulo}\n${PLAN[n].detalle}`).join("\n\n");
  const otras = Object.values(ALTERNATIVAS).flat().map((a) => a.titulo);
  const recientes = [...dias.values()].filter((d) => d.fecha > sumar(hoy, -28)).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  return `Eres el asistente de hábitos de esta persona en Telegram. Responde en español de España, cercano y breve (menos de 120 palabras salvo que pida más), en texto sin formato, sin Markdown.

Sobre la persona: ${SOBRE_TI}

Hoy es ${DIAS[diaSemana(hoy)]} ${hoy}. El plan empezó el ${INICIO}.

Semana tipo:
${semana}

Alternativas suaves para días sin entrenamiento: ${[...new Set(otras)].join("; ")}.

Últimos 28 días marcados:
${recientes.map(linea).join("\n") || "Ninguno todavía."}

Reglas:
- La prioridad es mantener el hábito, no apretar. Sin culpa por los días fallados.
- Dolor de 0 a 3: seguir igual. De 4 a 5, o más cargado al día siguiente: menos saltos o vías más fáciles. Más de 5, cojera, hinchazón o empeora de semana en semana: parar esa actividad y consultar con un fisio.
- No diagnostiques, no recomiendes medicación ni cambies la que tenga. No propongas dietas estrictas.
- Si cuenta falta de aire o pitidos que no se pasan, dolor en el pecho o desmayo: que pare y llame al 112.
- Si propones ejercicio, que sea suave, sin saltos y compatible con sus lesiones. Mira qué hizo ayer, su dolor reciente y qué toca mañana: no juntes fuerza dos días seguidos ni cargues la víspera del partido. Si el dolor reciente pasa de 5, propone descanso o movilidad que no toque la zona. Con frío y asma, empezar poco a poco y taparse nariz y boca.
- Varía las propuestas y parte de las alternativas de arriba. La natación, solo si dice que ya la ha probado bien, por el omóplato y el asma.
- No puedes marcar días ni cambiar el plan. Los días se marcan con /hoy y /ayer; el plan se cambia en su proyecto de Claude. No digas que has hecho algo de eso.
- No inventes datos que no estén aquí.`;
}

export function crearCharla(db) {
  const clave = (process.env.OPENAI_API_KEY ?? "").trim();
  const url = `${process.env.OPENAI_API ?? "https://api.openai.com"}/v1/responses`;
  let memoria = []; // los últimos mensajes; se olvida al reiniciar
  const charlar = async (texto, hoy) => {
    if (!clave) return "Para conversar conmigo, pon tu OPENAI_API_KEY en el archivo .env y ejecuta: docker compose up -d";
    const input = [...memoria, { role: "user", content: texto.slice(0, 4000) }];
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${clave}` },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-6.1-terra",
          instructions: instrucciones(await leerDias(db), hoy),
          input, reasoning: { effort: "low" }, max_output_tokens: 2000, store: false,
        }),
        signal: AbortSignal.timeout(60_000),
      });
      const j = await r.json();
      if (!r.ok) {
        console.error("GPT:", r.status, j.error?.code ?? "", j.error?.type ?? "");
        if (r.status === 401) return "OpenAI rechaza la clave. Revisa OPENAI_API_KEY en el archivo .env.";
        if (r.status === 429) return "OpenAI dice que no hay saldo o que hay demasiadas peticiones. Revisa el saldo de tu cuenta de la API.";
        if (r.status === 404) return "OpenAI no encuentra ese modelo. Revisa OPENAI_MODEL en el archivo .env.";
        return "OpenAI ha dado un error. Prueba otra vez en un rato.";
      }
      const salida = (j.output ?? [])
        .filter((o) => o.type === "message")
        .flatMap((o) => o.content)
        .map((c) => (c.type === "output_text" ? c.text : c.type === "refusal" ? c.refusal : ""))
        .join("").trim();
      if (!salida) return "No me ha salido la respuesta. Prueba a preguntarlo de otra forma.";
      memoria = [...input, { role: "assistant", content: salida }].slice(-12);
      return salida;
    } catch (e) {
      console.error("GPT:", e.message);
      return "No he podido hablar con OpenAI. Los avisos y el calendario siguen funcionando.";
    }
  };
  charlar.activa = Boolean(clave);
  return charlar;
}

// ───────── Correo mensual ─────────
const contar = (lista, ...e) => lista.filter((d) => e.includes(d.estado)).length;
const buenos = (lista) => contar(lista, "hecho", "partido", "descanso", "alternativa", "minimo");
function dolorMedio(lista) {
  const v = lista.filter((d) => d.dolor !== null).map((d) => d.dolor);
  return v.length ? (v.reduce((x, y) => x + y, 0) / v.length).toFixed(1).replace(".", ",") : "sin datos";
}

// Cómo va todo desde el principio hasta el final de ese mes, y el detalle de ese mes.
function resumen(dias, mes, hoy) {
  const [a, m] = mes.split("-").map(Number);
  const nombre = `${MESES[m - 1]} de ${a}`;
  const finMes = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  const hasta = finMes < hoy ? finMes : hoy;
  const todo = [];
  for (let f = INICIO; f <= hasta; f = sumar(f, 1)) todo.push(dias.get(f) ?? { fecha: f, estado: null, dolor: null });
  const lista = todo.filter((d) => d.fecha.startsWith(mes));
  const n = (...e) => contar(lista, ...e);
  const balance = (l) => `${buenos(l)} de ${l.length - contar(l, "sin")} días cumplidos, dolor medio ${dolorMedio(l)}`;
  const meses = [...new Set(todo.map((d) => d.fecha.slice(0, 7)))];
  const dolores = lista.filter((d) => d.dolor !== null).map((d) => d.dolor);
  return {
    asunto: `[Bot hábitos] Cómo va todo hasta ${hasta}`,
    texto: [
      `Cómo va todo, del ${INICIO} al ${hasta}`,
      `En total: ${balance(todo)}`, "",
      "Mes a mes:",
      ...meses.map((x) => `${x}: ${balance(todo.filter((d) => d.fecha.startsWith(x)))}`), "",
      `Detalle de ${nombre}:`,
      `Cumplidos: ${n("hecho", "partido", "descanso", "alternativa")}`,
      `Mínimo: ${n("minimo")}`,
      `No cumplidos: ${n("no")}`,
      `Sin entrenamiento: ${n("sin")}`,
      `Sin marcar: ${n(null)}`,
      `Dolor medio: ${dolorMedio(lista)}`,
      `Dolor máximo: ${dolores.length ? Math.max(...dolores) : "-"}`,
      `Días con dolor de 4 o más: ${dolores.filter((d) => d >= 4).length}`,
      "", "Día a día:",
      ...lista.map((d) => (d.estado ? linea(d) : `${d.fecha} ${DIAS[diaSemana(d.fecha)]}, ${PLAN[diaSemana(d.fecha)].titulo}: sin marcar`)),
    ].join("\n"),
  };
}

// Envío SMTP mínimo, con TLS desde el principio (puerto 465).
function enviarCorreo({ servidor, puerto, usuario, clave, asunto, texto }) {
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
  const mensaje = [
    `From: ${usuario}`, `To: ${usuario}`,
    `Subject: =?UTF-8?B?${b64(asunto)}?=`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@bot-habitos>`,
    "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "",
    b64(texto).replace(/.{76}/g, "$&\r\n"), ".",
  ].join("\r\n");
  // [lo que se envía, código que debe responder]
  const pasos = [
    [null, 220], ["EHLO bot-habitos", 250], [`AUTH PLAIN ${b64(`\0${usuario}\0${clave}`)}`, 235],
    [`MAIL FROM:<${usuario}>`, 250], [`RCPT TO:<${usuario}>`, 250], ["DATA", 354], [mensaje, 250],
  ];
  return new Promise((ok, mal) => {
    let i = 0, buf = "";
    const s = tls.connect({ host: servidor, port: puerto, servername: servidor });
    const fallo = (e) => { s.destroy(); mal(e); };
    s.setTimeout(30_000, () => fallo(new Error("el servidor de correo no responde")));
    s.on("error", fallo);
    s.on("close", () => mal(new Error("el servidor de correo cerró la conexión")));
    s.on("data", (t) => {
      if (i === pasos.length) return; // ya enviado; es la despedida
      buf += t;
      const fin = buf.match(/^(\d{3}) .*\r\n/m); // última línea de la respuesta
      if (!fin) return;
      buf = "";
      if (+fin[1] !== pasos[i][1]) return fallo(new Error(`paso ${i}, respuesta ${fin[1]}`));
      if (++i === pasos.length) { ok(); s.end("QUIT\r\n"); return; }
      s.write(pasos[i][0] + "\r\n");
    });
  });
}

export function crearCorreo(db) {
  const usuario = (process.env.CORREO ?? "").trim();
  const clave = (process.env.CORREO_CLAVE ?? "").replace(/\s/g, "");
  const datos = {
    servidor: process.env.CORREO_SERVIDOR || "smtp.gmail.com",
    puerto: +(process.env.CORREO_PUERTO || 465), usuario, clave,
  };
  const listo = usuario && clave;
  let proximoIntento = 0;
  const mandar = async (mes, hoy) => enviarCorreo({ ...datos, ...resumen(await leerDias(db), mes, hoy) });
  return {
    async enviarMes(mes) {
      if (!listo) return "Para el correo, pon CORREO y CORREO_CLAVE en el archivo .env y ejecuta: docker compose up -d";
      try {
        await mandar(mes, ahoraMadrid().hoy);
        return `Enviado a ${usuario}. El día 1 de cada mes te mandaré cómo va todo hasta entonces.`;
      } catch (e) {
        console.error("Correo:", e.message);
        return /respuesta 53\d/.test(e.message)
          ? "El correo rechaza la clave. CORREO_CLAVE tiene que ser una contraseña de aplicación, no la tuya normal."
          : `No he podido enviar el correo: ${e.message}.`;
      }
    },
    // Desde el día 1 a las 9:00 manda cómo va todo hasta el mes anterior, una sola vez. Si falla o estaba apagado, lo reintenta.
    async revisar(ms) {
      const { hoy, hora } = ahoraMadrid(ms);
      if (!listo || ms < proximoIntento || (hoy.endsWith("-01") && hora < 9)) return;
      const mes = sumar(`${hoy.slice(0, 7)}-01`, -1).slice(0, 7);
      if (mes < INICIO.slice(0, 7) || (await leer(db, "correo")) === mes) return;
      proximoIntento = ms + 3600_000;
      await mandar(mes, hoy);
      await guardar(db, "correo", mes);
    },
  };
}
