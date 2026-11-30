// Vercel serverless function: emails you when someone opens the portfolio.
// Location: <project root>/api/notify.js  (next to src/, NOT inside it)
//
// Required environment variables (Vercel > Project > Settings > Environment Variables):
//   RESEND_API_KEY  your Resend API key
//   NOTIFY_TO       the email address that receives the alerts

// true  = email shows a masked IP (103.45.67.x), better for privacy
// false = email shows the full IP
const MASK_IP = false;

const BOT = /bot|crawl|spider|preview|slurp|facebookexternalhit|lighthouse|headless|curl|wget/i;

// Visitor-controlled values go into HTML, so escape and shorten them
const esc = (v = "") =>
  String(v)
    .slice(0, 300)
    .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const decode = (v = "") => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

const getIp = (h) => {
  const raw = (h["x-forwarded-for"] || "").split(",")[0].trim() || h["x-real-ip"] || "unknown";
  if (!MASK_IP || raw === "unknown") return raw;
  return raw.includes(":")
    ? raw.split(":").slice(0, 3).join(":") + ":x" // IPv6
    : raw.replace(/\.\d+$/, ".x"); // IPv4
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();

  const h = req.headers;
  const ua = h["user-agent"] || "";
  if (BOT.test(ua)) return res.status(204).end();

  const b = req.body && typeof req.body === "object" ? req.body : {};

  // Approximate location comes from Vercel's built-in headers
  const city = decode(h["x-vercel-ip-city"]) || "Unknown city";
  const region = h["x-vercel-ip-country-region"] || "";
  const country = h["x-vercel-ip-country"] || "Unknown country";
  const ip = getIp(h);

  const rows = [
    ["Link tag (ref)", b.ref || "none"],
    ["Location (approx.)", [city, region, country].filter(Boolean).join(", ")],
    ["IP address", ip],
    ["Came from", b.referrer || "direct / unknown"],
    ["Device / browser", ua],
    ["Screen", b.screen],
    ["Language", b.language],
    ["Timezone", b.timezone],
    ["Time (IST)", new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })],
  ];

  const html = `<h3>Someone opened your portfolio</h3>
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
        subject: `Portfolio visit${b.ref ? ` (${esc(b.ref)})` : ""} from ${city}, ${country}`,
        html,
      }),
    });
    return res.status(r.ok ? 200 : 502).end();
  } catch {
    return res.status(502).end();
  }
}