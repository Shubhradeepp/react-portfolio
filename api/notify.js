// Vercel serverless function: emails you what visitors do on your portfolio.
// Location: <project root>/api/notify.js  (next to src/, NOT inside it)
//
// Environment variables (Vercel > Project > Settings > Environment Variables):
//   RESEND_API_KEY  your Resend API key
//   NOTIFY_TO       the email address that receives the alerts
//
// Three kinds of email:
//   connect  someone filled in the "Connect" form (name, email, message). Reply goes to THEM.
//   open     someone arrived (location, device, where they came from, visit number)
//   action   they did something important (resume download, GitHub / LinkedIn / email / project click)
//   summary  how long they stayed, how far they scrolled, which sections they saw

// true = email shows a masked IP (103.45.67.x), false = full IP
const MASK_IP = false;

// Only requests coming from these hosts are accepted. Add your custom domain here if you get one.
const ALLOWED_HOSTS = ["shubhradeep-maity-dev-portfolio.vercel.app"];

const ACTIONS = {
  resume: "Resume downloaded",
  github: "GitHub profile clicked",
  linkedin: "LinkedIn profile clicked",
  email: "Email link clicked",
  project: "Project link clicked",
  copyemail: "Email address copied",
};

const BOT = /bot|crawl|spider|preview|slurp|facebookexternalhit|lighthouse|headless|curl|wget/i;

// ---------- helpers ----------
const esc = (v = "", max = 300) =>
  String(v)
    .slice(0, max)
    .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v = "", max = 60) => String(v).replace(/[\r\n\t]/g, " ").slice(0, max);
const clamp = (n, lo, hi) => Math.min(Math.max(Number(n) || 0, lo), hi);

const decode = (v = "") => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

const rawIp = (h) => (h["x-forwarded-for"] || "").split(",")[0].trim() || h["x-real-ip"] || "unknown";

const showIp = (raw) => {
  if (!MASK_IP || raw === "unknown") return raw;
  return raw.includes(":") ? raw.split(":").slice(0, 3).join(":") + ":x" : raw.replace(/\.\d+$/, ".x");
};

// "iPhone · Safari (LinkedIn app)" instead of the long browser string
const device = (ua) => {
  const os = /iPhone/.test(ua) ? "iPhone"
    : /iPad/.test(ua) ? "iPad"
    : /Android/.test(ua) ? "Android"
    : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "Mac"
    : /Linux/.test(ua) ? "Linux"
    : "Unknown OS";
  const browser = /Edg\//.test(ua) ? "Edge"
    : /OPR\/|Opera/.test(ua) ? "Opera"
    : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /Chrome|CriOS/.test(ua) ? "Chrome"
    : /Safari/.test(ua) ? "Safari"
    : "Unknown browser";
  const app = /LinkedInApp/.test(ua) ? " (LinkedIn app)"
    : /Instagram/.test(ua) ? " (Instagram app)"
    : /FBAN|FBAV/.test(ua) ? " (Facebook app)"
    : "";
  return `${os} · ${browser}${app}`;
};

const fmtTime = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

// ---------- spam protection (best effort: serverless instances are short-lived) ----------
const fromMySite = (h) => {
  try {
    return ALLOWED_HOSTS.includes(new URL(h.origin || h.referer || "").hostname);
  } catch {
    return false;
  }
};

const hits = new Map();
const rateLimited = (ip) => {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 500) hits.clear();
  return recent.length > 8; // max 8 requests per IP per minute
};

const seen = new Set();
const isDuplicate = (key) => {
  if (seen.has(key)) return true;
  seen.add(key);
  if (seen.size > 2000) seen.clear();
  return false;
};

// ---------- handler ----------
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  const h = req.headers;
  const ua = h["user-agent"] || "";
  if (BOT.test(ua)) return res.status(204).end();
  if (!fromMySite(h)) return res.status(403).end();

  let b = req.body;
  if (typeof b === "string") {
    try {
      b = JSON.parse(b);
    } catch {
      b = {};
    }
  }
  if (!b || typeof b !== "object") b = {};

  const { type, sid } = b;
  if (!["open", "action", "summary", "connect"].includes(type) || !/^[\w-]{8,64}$/.test(sid || "")) {
    return res.status(400).end();
  }
  if (type === "action" && !Object.hasOwn(ACTIONS, b.action)) return res.status(400).end();

  const ip = rawIp(h);
  if (rateLimited(ip)) return res.status(429).end();

  const n = clamp(b.n, 1, 3);
  const key =
    type === "open"
      ? `${sid}:open`
      : type === "action"
      ? `${sid}:action:${b.action}`
      : type === "connect"
      ? `${sid}:connect:${n}`
      : `${sid}:summary:${n}`;
  // Connect requests are marked as used only after the email really went out, so a failed send can be retried
  if (type === "connect") {
    if (seen.has(key)) return res.status(429).end();
  } else if (isDuplicate(key)) {
    return res.status(204).end();
  }

  // Approximate location comes from Vercel's built-in headers
  const city = decode(h["x-vercel-ip-city"]) || "Unknown city";
  const region = h["x-vercel-ip-country-region"] || "";
  const country = h["x-vercel-ip-country"] || "Unknown country";
  const where = [city, region, country].filter(Boolean).join(", ");
  const tag = b.ref ? ` (${clean(b.ref)})` : "";
  const when = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });

  const common = [
    ["Link tag (ref)", b.ref || "none"],
    ["Location (approx.)", where],
    ["IP address", showIp(ip)],
    ["Device", device(ua)],
    ["Came from", b.referrer || "direct / unknown"],
  ];
  const tail = [["Time (IST)", when], ["Session", sid.slice(0, 8)]];

  let title, subject, rows;
  let replyTo;
  let messageHtml = "";

  if (type === "open") {
    const visits = clamp(b.visits, 1, 999) || 1;
    title = "Someone opened your portfolio";
    subject = `Portfolio visit${tag} from ${clean(city)}, ${clean(country)}`;
    rows = [
      ...common,
      ["Visit", `#${visits} from this browser`],
      ["Screen", b.screen],
      ["Language", b.language],
      ["Timezone", b.timezone],
      ...tail,
    ];
  } else if (type === "action") {
    title = ACTIONS[b.action];
    subject = `${ACTIONS[b.action]}${tag} · ${clean(city)}, ${clean(country)}`;
    rows = [
      ["What they did", ACTIONS[b.action]],
      ["Details", clean(b.label, 120) || "n/a"],
      ["Link", b.detail || "n/a"],
      ...common,
      ...tail,
    ];
  } else if (type === "connect") {
    if (b.website) return res.status(200).end(); // honeypot field: bots think it worked
    const name = clean(b.name, 100).trim();
    const email = clean(b.email, 150).trim();
    const subj = clean(b.subject, 100).trim() || "Connection request";
    const message = String(b.message || "").trim().slice(0, 2000);
    if (!name || !EMAIL.test(email) || !message) return res.status(400).end();

    replyTo = email; // hitting Reply in your mail app answers the visitor directly
    title = "New connection request";
    subject = `${subj} - ${name}`;
    messageHtml = `<p><b>Message</b></p><div style="white-space:pre-wrap;border-left:4px solid #2f78f0;padding:8px 14px;margin:0 0 16px">${esc(
      message,
      2000
    )}</div>`;
    rows = [["Name", name], ["Email", email], ["Subject", subj], ...common, ...tail];
  } else {
    const secs = clamp(b.seconds, 0, 86_400);
    const pct = clamp(Math.round((Number(b.scroll) || 0) * 100), 0, 100);
    const list = (v) =>
      (Array.isArray(v) ? v : []).slice(0, 12).map((s) => clean(s, 30)).join(" → ") || "none";
    const dwell = Object.entries(b.dwell && typeof b.dwell === "object" ? b.dwell : {})
      .slice(0, 12)
      .map(([k, v]) => [clean(k, 30), clamp(v, 0, 86_400)])
      .sort((x, y) => y[1] - x[1])
      .slice(0, 6)
      .map(([k, v]) => `${k} ${fmtTime(v)}`)
      .join(", ");
    const steps = (Array.isArray(b.timeline) ? b.timeline : [])
      .slice(0, 40)
      .map((e) => `${fmtClock(clamp(e?.t, 0, 86_400))}  ${clean(e?.text, 80)}`);
    if (steps.length) {
      messageHtml = `<p><b>What they did (timeline)</b></p><ol style="padding-left:22px;margin:0 0 16px">${steps
        .map((t) => `<li>${esc(t)}</li>`)
        .join("")}</ol>`;
    }
    title = "Visit summary";
    subject = `Visit summary${tag}: ${fmtTime(secs)} on site · ${clean(city)}`;
    rows = [
      ["Time on site", fmtTime(secs)],
      ["Scrolled", `${pct}% of the page`],
      ["Time per section", dwell || "n/a"],
      ["Last section", clean(b.leftAt, 30) || "n/a"],
      ["Sections seen", list(b.sections)],
      ["Actions", list(b.actions)],
      ...common,
      ...tail,
    ];
  }

  const html = `<h3>${esc(title)}</h3>${messageHtml}
<table cellpadding="6">${rows
    .map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`)
    .join("")}</table>`;

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Portfolio Alerts <onboarding@resend.dev>",
        to: [process.env.NOTIFY_TO],
        subject,
        html,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });
    if (r.ok && type === "connect") seen.add(key);
    return res.status(r.ok ? 200 : 502).end();
  } catch {
    return res.status(502).end();
  }
}