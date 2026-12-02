import { useRef, useState } from "react";
import profile from "../../data/profile.json";
import { Star } from "../ui/Decor";
import styles from "./ConnectStar.module.css";

const FIRST_NAME = profile.name.split(" ")[0];
const DEFAULT_SUBJECT = "Connection request";
const DEFAULT_MESSAGE = `Hi ${FIRST_NAME},\n\nI came across your portfolio and would like to connect. I'd love to talk about a possible opportunity or collaboration.\n\nLooking forward to hearing from you.`;

// Reuse the visit session id (created by useVisitNotify) so the email can be linked to the visit
const getSid = () => {
  const fresh = () => `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  try {
    let sid = sessionStorage.getItem("visit-sid");
    if (!sid) {
      sid = crypto.randomUUID?.() ?? fresh();
      sessionStorage.setItem("visit-sid", sid);
    }
    return sid;
  } catch {
    return fresh();
  }
};

/** The popping star in the hero. Click it to open a "Connection request" form that emails you. */
export const ConnectStar = () => {
  const dialogRef = useRef(null);
  const sentCount = useRef(0);
  const [status, setStatus] = useState("idle"); // idle | sending | sent | error
  const [sentTo, setSentTo] = useState("");

  const open = () => {
    setStatus("idle");
    dialogRef.current?.showModal();
  };
  const close = () => dialogRef.current?.close();
  // The dialog element itself is only the click target when the dark backdrop is clicked
  const onBackdropClick = (e) => {
    if (e.target === dialogRef.current) close();
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (status === "sending") return;
    const form = new FormData(e.currentTarget);
    const params = new URLSearchParams(window.location.search);
    setStatus("sending");
    try {
      const res = await fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "connect",
          sid: getSid(),
          n: sentCount.current + 1,
          name: form.get("name"),
          email: form.get("email"),
          subject: form.get("subject"),
          message: DEFAULT_MESSAGE, // generic note, not shown in the form
          website: form.get("website"), // honeypot, real people leave it empty
          ref: params.get("ref"),
          referrer: document.referrer,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      sentCount.current += 1;
      setSentTo(String(form.get("email")));
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  };

  return (
    <>
      <button
        type="button"
        className={styles.starBtn}
        onClick={open}
        aria-label={`Connect with ${FIRST_NAME}`}
        aria-haspopup="dialog"
      >
        <Star className={styles.starSvg} points={12} inner={36} />
        <span className={styles.label} aria-hidden="true">
          Connect
        </span>
      </button>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby="connect-title"
        onClick={onBackdropClick}
      >
        <div className={styles.panel}>
          {status === "sent" ? (
            <div className={styles.done} role="status">
              <h2 id="connect-title" className={styles.title}>
                Request sent
              </h2>
              <p>
                Thanks! I'll reply to <strong>{sentTo}</strong> soon.
              </p>
              <button type="button" className="btn btn-primary" onClick={close}>
                Close
              </button>
            </div>
          ) : (
            <form onSubmit={onSubmit}>
              <div className={styles.bar}>
                <button type="button" className={styles.close} onClick={close} aria-label="Close">
                  ×
                </button>
                <h2 id="connect-title" className={styles.title}>
                  Let's connect
                </h2>
                <button
                  type="submit"
                  className={styles.send}
                  disabled={status === "sending"}
                  aria-label="Send connection request"
                  title="Send connection request"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path
                      d="M5 12h14M12 5l7 7-7 7"      // new: right arrow →                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </div>
              {/* <p className={styles.hint}>
                Your browser may offer to fill in your saved name and email. I only use them to reply.
              </p> */}

              <label className={styles.field}>
                <span>Your name</span>
                <input name="name" type="text" required autoComplete="name" maxLength={100} />
              </label>
              <label className={styles.field}>
                <span>Your email</span>
                <input name="email" type="email" required autoComplete="email" maxLength={150} />
              </label>
              <label className={styles.field}>
                <span>Subject</span>
                <input name="subject" type="text" required defaultValue={DEFAULT_SUBJECT} maxLength={100} />
              </label>

              {/* Honeypot: hidden from people, bots tend to fill it */}
              <input
                className={styles.trap}
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
              />

              {status === "error" && (
                <p className={styles.error} role="alert">
                  Couldn't send that. Please email me directly at{" "}
                  <a href={`mailto:${profile.email}?subject=${encodeURIComponent(DEFAULT_SUBJECT)}`}>
                    {profile.email}
                  </a>
                  .
                </p>
              )}
            </form>
          )}
        </div>
      </dialog>
    </>
  );
};