// Rose's admin page: log in, then requests (approve / refuse), upcoming bookings (paid, cancel) and days (block).
// Guests' words are always set as text, never as HTML.
(function () {
  "use strict";

  const api = new URL("../api/admin/", location.href);
  const DAYS_SHOWN = 60;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const KIND = { session: "Session", stay: "Stay", home: "Home visit" };
  const THERAPY = { massage: "Massage therapy", tre: "Somatic therapy (TRE)", hypnotherapy: "Hypnotherapy", ifs: "IFS therapy", nutrition: "Dietetics and nutrition" };
  const $ = (id) => document.getElementById(id);
  let data = { bookings: [], blocked: [], timeZone: "Europe/Paris" };

  const say = (message, isError = false) => { $("status").textContent = message; $("status").classList.toggle("is-error", isError); };
  const when = (iso, withTime = true) => new Intl.DateTimeFormat("en-GB", {
    timeZone: data.timeZone, weekday: "short", day: "numeric", month: "short", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(new Date(iso));
  const localDate = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: data.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

  /** An element with text (never HTML) and children. */
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((child) => child !== null && child !== undefined));
    return node;
  }

  async function call(method, path, body) {
    const sendsBody = method !== "GET";
    const response = await fetch(new URL(path, api), {
      method, credentials: "same-origin",
      headers: sendsBody ? { "content-type": "application/json" } : {},
      body: sendsBody ? JSON.stringify(body ?? {}) : undefined,
    });
    const json = await response.json().catch(() => ({}));
    if (response.status === 401) { showLogin(); throw new Error(json.error ?? "Please log in"); }
    if (!response.ok) throw new Error(json.error ?? `Error ${response.status}`);
    return json;
  }

  function summary(booking) {
    if (booking.kind === "session") return `${THERAPY[booking.therapy] ?? booking.therapy} · ${when(booking.starts_at)}`;
    if (booking.kind === "stay") {
      const nights = Math.round((Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / DAY_MS);
      return `${when(booking.starts_at, false)} · ${nights} night${nights > 1 ? "s" : ""} · ${booking.persons} ${booking.persons > 1 ? "people" : "person"} · ${booking.bungalow}`;
    }
    return `${when(booking.starts_at, false)} · ${booking.address}`;
  }

  function action(label, handler, primary = false) {
    return el("button", { type: "button", className: `btn ${primary ? "btn-primary" : "btn-ghost"}`, textContent: label, onclick: async () => {
      try { say("…"); await handler(); await refresh(); say(""); } catch (error) { say(error.message, true); }
    } });
  }

  function card(booking, actions) {
    return el("article", { className: "admin-card" },
      el("h3", { textContent: `${KIND[booking.kind]} — ${booking.name}` },
        booking.paid ? el("span", { className: "tag paid", textContent: "paid" }) : null,
        booking.status === "pending" ? null : el("span", { className: "tag", textContent: booking.status })),
      el("p", { textContent: `${summary(booking)} · ${booking.price_eur} €` }),
      el("p", {}, el("a", { href: `tel:${booking.phone.replace(/[^+0-9]/g, "")}`, textContent: booking.phone }), " · ",
        el("a", { href: `mailto:${booking.email}`, textContent: booking.email }), ` · ${booking.language.toUpperCase()}`),
      booking.message ? el("p", { textContent: `“${booking.message}”` }) : null,
      el("div", { className: "actions" }, ...actions(booking)));
  }

  function list(view, bookings, actions, emptyText) {
    const container = document.querySelector(`[data-view="${view}"]`);
    container.replaceChildren(...(bookings.length ? bookings.map((booking) => card(booking, actions)) : [el("p", { className: "empty", textContent: emptyText })]));
  }

  function showDays() {
    const blocked = new Set(data.blocked);
    const rows = [];
    for (let k = 0; k < DAYS_SHOWN; k++) {
      const date = localDate(Date.now() + k * DAY_MS);
      const that = data.bookings.filter((b) => ["pending", "approved"].includes(b.status) && localDate(Date.parse(b.starts_at)) <= date && localDate(Date.parse(b.ends_at) - 1) >= date);
      const isBlocked = blocked.has(date);
      rows.push(el("div", { className: `day-row${isBlocked ? " blocked" : ""}` },
        el("div", {}, el("span", { className: "day-name", textContent: when(`${date}T12:00:00Z`, false) }),
          el("small", { textContent: that.length ? that.map((b) => `${KIND[b.kind]}: ${b.name}${b.status === "pending" ? " (to answer)" : ""}`).join(" · ") : (isBlocked ? "blocked: no new requests" : "free") })),
        action(isBlocked ? "Unblock" : "Block", () => call("POST", "blocked-days", { date, blocked: !isBlocked }))));
    }
    document.querySelector('[data-view="days"]').replaceChildren(...rows);
  }

  function render() {
    const pending = data.bookings.filter((b) => b.status === "pending");
    const upcoming = data.bookings.filter((b) => b.status === "approved" && Date.parse(b.ends_at) > Date.now());
    $("requestCount").textContent = pending.length ? `(${pending.length})` : "";
    list("requests", pending, (b) => [
      action("Approve", () => call("POST", `bookings/${b.id}/approve`), true),
      action("Refuse", () => call("POST", `bookings/${b.id}/refuse`)),
    ], "No request waiting.");
    list("upcoming", upcoming, (b) => [
      action(b.paid ? "Mark unpaid" : "Mark paid", () => call("POST", `bookings/${b.id}/paid`, { paid: !b.paid }), !b.paid),
      action("Cancel", () => { if (!b.cancelArmed) { b.cancelArmed = true; say("Tap Cancel again to cancel this booking (the guest gets an email)."); throw new Error("Tap Cancel again to confirm"); } return call("POST", `bookings/${b.id}/cancel`); }),
    ], "Nothing booked yet.");
    showDays();
  }

  async function refresh() {
    data = await call("GET", "bookings");
    render();
  }

  function showLogin() {
    $("panel").hidden = true;
    $("logout").hidden = true;
    $("login").hidden = false;
  }

  async function showPanel() {
    await refresh();
    $("login").hidden = true;
    $("panel").hidden = false;
    $("logout").hidden = false;
  }

  $("login").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await call("POST", "login", { password: $("password").value });
      $("password").value = "";
      say("");
      await showPanel();
    } catch (error) { say(error.message, true); }
  });
  $("logout").addEventListener("click", async () => { await call("POST", "logout", {}).catch(() => {}); showLogin(); });
  for (const tab of document.querySelectorAll("[data-tab]")) {
    tab.addEventListener("click", () => {
      for (const other of document.querySelectorAll("[data-tab]")) other.setAttribute("aria-selected", String(other === tab));
      for (const view of document.querySelectorAll("[data-view]")) view.hidden = view.dataset.view !== tab.dataset.tab;
    });
  }

  showPanel().catch(() => showLogin());
})();
