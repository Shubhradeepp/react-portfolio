import { useEffect } from "react";

// Sends one anonymous visit ping per browser session.
export const useVisitNotify = () => {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    try {
      // Open the site once with ?owner=1 in your own browser to stop alerts for your visits
      if (params.get("owner") === "1") localStorage.setItem("owner", "1");
      if (params.get("owner") === "0") localStorage.removeItem("owner");
      if (localStorage.getItem("owner")) return;
      if (sessionStorage.getItem("visit-sent")) return;
      sessionStorage.setItem("visit-sent", "1");
    } catch {
      return;
    }
    if (["localhost", "127.0.0.1"].includes(window.location.hostname)) return;
    if (navigator.webdriver) return;

    fetch("/api/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        ref: params.get("ref"),
        referrer: document.referrer,
        language: navigator.language,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        screen: `${window.innerWidth}x${window.innerHeight}`,
      }),
    }).catch(() => {});
  }, []);
};