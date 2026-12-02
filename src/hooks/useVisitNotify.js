import { useEffect } from "react";

const API = "/api/notify";

// Friendly names for the section ids in your page
const NAMES = {
  top: "Home",
  about: "About",
  skills: "Skills",
  experience: "Experience",
  projects: "Projects",
  contact: "Contact",
};
const nameOf = (id) => NAMES[id] || id;
const short = (s = "", n = 60) => String(s).replace(/\s+/g, " ").trim().slice(0, n);

// Sends the server anonymous visit info: arrival, important clicks, and a "what they did" summary.
const send = (payload) => {
  const body = JSON.stringify(payload);
  try {
    // sendBeacon survives tab close, downloads and navigation
    if (navigator.sendBeacon?.(API, new Blob([body], { type: "application/json" }))) return;
  } catch {
    /* fall through to fetch */
  }
  fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(
    () => {}
  );
};

// Turns a clicked link or button into a readable line for the timeline.
// `action` marks the important ones that also trigger an instant email.
const describe = (el) => {
  const label = el.getAttribute("aria-label") || "";
  const text = short(el.textContent, 40);
  const href = el.getAttribute("href") || "";
  const section = el.closest("section[id]")?.id;

  if (/^Connect with/i.test(label)) return { text: "Opened the Connect form" };
  if (/theme/i.test(label)) return { text: "Switched theme" };
  if (/^Open photo/i.test(label)) return { text: short(label, 80) };
  if (el.closest('[aria-label="Filter projects by category"]')) return { text: `Filtered projects: ${text}` };
  if (el.hasAttribute("aria-expanded") && section === "experience") return { text: `Toggled role: ${text}` };
  if (el.tagName === "BUTTON" && section === "contact" && /^Cop(y|ied)/i.test(text)) {
    return { text: "Copied your email address", action: "copyemail" };
  }

  if (el.tagName !== "A") return null;

  if (el.hasAttribute("download") || /\.pdf($|\?)/i.test(href)) {
    return { text: "Downloaded resume", action: "resume", detail: el.href };
  }
  if (href.startsWith("mailto:")) return { text: "Clicked your email link", action: "email", detail: href };

  const external = el.hostname && el.hostname !== window.location.hostname;
  if (external && section === "projects") {
    const title = short(el.closest("article, li")?.querySelector("h2, h3, h4")?.textContent, 50) || el.hostname;
    return { text: `Opened project link: ${title} (${short(el.textContent, 20)})`, action: "project", detail: el.href };
  }
  if (/(^|\.)github\.com$/i.test(el.hostname)) return { text: "Clicked GitHub profile", action: "github", detail: el.href };
  if (/(^|\.)linkedin\.com$/i.test(el.hostname)) {
    return { text: "Clicked LinkedIn profile", action: "linkedin", detail: el.href };
  }
  if (href.startsWith("#")) return { text: `Jumped to ${nameOf(href.slice(1))}` };
  if (external) return { text: `Clicked external link: ${el.hostname}` };
  return null;
};

export const useVisitNotify = () => {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    // ---- who not to track ----
    try {
      // Open the site once with ?owner=1 in your own browser to stop alerts for your visits
      if (params.get("owner") === "1") localStorage.setItem("owner", "1");
      if (params.get("owner") === "0") localStorage.removeItem("owner");
      if (localStorage.getItem("owner")) return;
    } catch {
      return;
    }
    if (["localhost", "127.0.0.1"].includes(window.location.hostname)) return;
    if (navigator.webdriver) return;

    // ---- session id and visit counter ----
    let sid;
    let visits = 1;
    let firstOfSession = false;
    try {
      sid = sessionStorage.getItem("visit-sid");
      if (!sid) {
        sid = crypto.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
        sessionStorage.setItem("visit-sid", sid);
        firstOfSession = true;
        visits = (Number(localStorage.getItem("visit-count")) || 0) + 1;
        localStorage.setItem("visit-count", String(visits));
      }
    } catch {
      return;
    }

    const base = () => ({
      sid,
      ref: params.get("ref"),
      referrer: document.referrer,
      language: navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      screen: `${window.innerWidth}x${window.innerHeight}`,
    });

    // 1. Arrival
    if (firstOfSession) send({ ...base(), type: "open", visits });

    // ---- timeline of everything they do (seconds since the page loaded) ----
    const timeline = [];
    const log = (text) => {
      if (timeline.length >= 40 || timeline.at(-1)?.text === text) return;
      timeline.push({ t: Math.round(performance.now() / 1000), text: short(text, 80) });
    };

    // 2. Clicks: everything goes in the timeline, the important ones also email you instantly (once per kind)
    const actionsDone = [];
    const onClick = (e) => {
      const el = e.target.closest?.("a, button");
      if (!el) return;
      const info = describe(el);
      if (!info) return;
      log(info.text);
      if (info.action && !actionsDone.includes(info.action)) {
        actionsDone.push(info.action);
        send({ ...base(), type: "action", action: info.action, label: info.text, detail: info.detail || "" });
      }
    };
    document.addEventListener("click", onClick);

    // 3. Which section they are reading. A section counts as "current" while it crosses the middle of the screen.
    const sectionsSeen = [];
    const dwell = {}; // seconds spent per section
    let current = null;
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (!en.isIntersecting || !en.target.id) return;
          current = en.target.id;
          if (!sectionsSeen.includes(current)) {
            sectionsSeen.push(current);
            log(`Viewed ${nameOf(current)}`);
          }
        }),
      { rootMargin: "-40% 0px -40% 0px", threshold: 0 }
    );
    document.querySelectorAll("section[id]").forEach((s) => io.observe(s));

    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && current) dwell[current] = (dwell[current] || 0) + 1;
    }, 1000);

    // 4. Scroll depth and active time on page
    let maxScroll = 0;
    const onScroll = () => {
      const total = document.documentElement.scrollHeight;
      if (total > 0) maxScroll = Math.max(maxScroll, (window.scrollY + window.innerHeight) / total);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    let activeMs = 0;
    let since = document.visibilityState === "visible" ? Date.now() : null;
    const activeSeconds = () => Math.round((activeMs + (since ? Date.now() - since : 0)) / 1000);

    // 5. Summary when the visitor leaves or switches away (max 3 per session, only if something changed)
    let sentCount = 0;
    let lastSecs = 0;
    let lastEvents = 0;
    const sendSummary = () => {
      const seconds = activeSeconds();
      if (sentCount >= 3 || seconds < 10) return;
      if (sentCount > 0 && seconds - lastSecs < 20 && timeline.length === lastEvents) return;
      sentCount += 1;
      lastSecs = seconds;
      lastEvents = timeline.length;
      send({
        ...base(),
        type: "summary",
        n: sentCount,
        seconds,
        scroll: maxScroll,
        sections: sectionsSeen.map(nameOf),
        actions: actionsDone,
        dwell: Object.fromEntries(Object.entries(dwell).map(([id, s]) => [nameOf(id), s])),
        leftAt: current ? nameOf(current) : "",
        timeline,
      });
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (since) {
          activeMs += Date.now() - since;
          since = null;
        }
        log("Left the page (tab or app hidden)");
        sendSummary();
      } else {
        since = Date.now();
        log("Came back to the page");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("scroll", onScroll);
      io.disconnect();
    };
  }, []);
};