// The Book page: asks the booking server what is free, lets the guest pick it, sends the request. The server checks and
// prices everything again; the price shown here is only a preview of its rule.
(function () {
  "use strict";

  const form = document.getElementById("bookingForm");
  if (!form) return;
  const text = JSON.parse(document.getElementById("bookingText").textContent);
  const api = new URL(form.dataset.api, location.href);
  const language = form.dataset.lang;
  const locale = language === "fr" ? "fr-FR" : "en-GB";
  const RANGE_DAYS = 62;                       // the server's longest range: two months
  const $ = (id) => document.getElementById(id);
  const state = { kind: "session", catalogue: null, sessionDays: [], day: null, time: null, stayDay: null };

  const dayLabel = (date) => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));
  const say = (message, isError = false) => { $("bookingStatus").textContent = message; $("bookingStatus").classList.toggle("is-error", isError); };

  async function get(path) {
    const response = await fetch(new URL(path, api));
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  /** Tappable choices in a row; the picked one is aria-selected. */
  function chips(container, items, label, onPick, picked) {
    container.replaceChildren(...items.map((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.textContent = label(item);
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(item === picked));
      button.addEventListener("click", () => onPick(item));
      return button;
    }));
    if (!items.length) container.textContent = text.nothingFree;
  }

  function options(select, values, label) {
    select.replaceChildren(...values.map((value) => new Option(label(value), value)));
  }
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => from + k);

  function showSession() {
    chips($("sessionDays"), state.sessionDays.map((d) => d.date), dayLabel, (date) => { state.day = date; state.time = null; showSession(); }, state.day);
    const day = state.sessionDays.find((d) => d.date === state.day);
    chips($("sessionTimes"), day ? day.starts : [], (time) => (language === "fr" ? time.replace(":", " h ") : time), (time) => { state.time = time; showSession(); }, state.time);
    if (!day) $("sessionTimes").textContent = text.pickDayFirst;
    showPrice();
  }

  function showStay() {
    chips($("stayDays"), state.stayNights.filter((n) => n.free > 0).map((n) => n.date), dayLabel, (date) => { state.stayDay = date; showStay(); }, state.stayDay);
    showPrice();
  }

  function showPrice() {
    const { sessions, stay, homeVisit } = state.catalogue;
    const nights = Number($("nights").value), persons = Number($("persons").value);
    const prices = {
      session: `${sessions.priceEur} € · 2 h`,
      stay: `${nights * (stay.pricePerNightEur + (persons - 1) * stay.extraPersonPerNightEur)} € · ${nights} ${nights > 1 ? text.nightsWord : text.nightWord}`,
      home: `${homeVisit.priceEur} € · ${homeVisit.persons} ${text.peopleWord}`,
    };
    $("bookingPrice").textContent = prices[state.kind];
  }

  function pickKind(kind) {
    state.kind = kind;
    for (const part of form.querySelectorAll(".booking-part")) part.hidden = part.dataset.kind !== kind;
    say("");
    showPrice();
  }

  /** The request body for the chosen kind, or an error message if something is missing. */
  function request() {
    const fields = Object.fromEntries(["name", "email", "phone", "message", "website"].map((name) => [name, form.elements[name].value.trim()]));
    const base = { ...fields, language, kind: state.kind };
    if (!fields.name || !fields.email || !fields.phone) return { missing: text.missingContact };
    if (state.kind === "session") return state.time ? { body: { ...base, therapy: $("therapy").value, date: state.day, start: state.time } } : { missing: text.missingTime };
    if (state.kind === "stay") return state.stayDay ? { body: { ...base, date: state.stayDay, nights: Number($("nights").value), persons: Number($("persons").value) } } : { missing: text.missingArrival };
    const date = $("homeDate").value, address = $("address").value.trim();
    return date && address ? { body: { ...base, date, address } } : { missing: text.missingHome };
  }

  async function submit(event) {
    event.preventDefault();
    const { body, missing } = request();
    if (missing) return say(missing, true);
    $("bookingSubmit").disabled = true;
    say(text.sending);
    try {
      const response = await fetch(new URL("bookings", api), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (response.ok) {
        const { holdMinutes } = await response.json();
        form.hidden = true;
        $("bookingDone").hidden = false;
        $("bookingDoneText").textContent = text.doneText.replace("{email}", body.email).replace("{minutes}", holdMinutes ?? "");
        return;
      }
      const messages = { 409: text.taken, 429: text.tooMany };
      say(messages[response.status] ?? text.failed, true);
      if (response.status === 409) await loadAvailability();
    } catch {
      say(text.failed, true);
    } finally {
      $("bookingSubmit").disabled = false;
    }
  }

  async function loadAvailability() {
    const from = state.catalogue.window.first;
    const [sessions, stays] = await Promise.all([get(`availability?kind=session&from=${from}&days=${RANGE_DAYS}`), get(`availability?kind=stay&from=${from}&days=${RANGE_DAYS}`)]);
    state.sessionDays = sessions.days;
    state.stayNights = stays.nights;
    if (!state.sessionDays.some((d) => d.date === state.day)) { state.day = state.sessionDays[0]?.date ?? null; state.time = null; }
    if (!state.stayNights.some((n) => n.date === state.stayDay && n.free > 0)) state.stayDay = null;
    showSession();
    showStay();
  }

  async function start() {
    try {
      state.catalogue = await get("catalogue");
    } catch {
      form.hidden = false;
      say(text.offline, true);
      $("bookingSubmit").disabled = true;
      return;
    }
    if (!state.catalogue.open) {
      $("bookingClosed").hidden = false;
      return;
    }
    form.hidden = false;
    const { sessions, stay, window } = state.catalogue;
    options($("therapy"), sessions.therapies, (id) => text.therapies[id] ?? id);
    options($("nights"), range(stay.minNights, stay.maxNights), (n) => `${n} ${n > 1 ? text.nightsWord : text.nightWord}`);
    options($("persons"), range(1, stay.maxPersons), (n) => `${n}`);
    Object.assign($("homeDate"), { min: window.first, max: window.last });
    for (const id of ["nights", "persons"]) $(id).addEventListener("change", showPrice);
    for (const radio of form.elements.kind) radio.addEventListener("change", () => pickKind(radio.value));
    form.addEventListener("submit", submit);
    pickKind("session");
    try { await loadAvailability(); } catch { say(text.offline, true); }
  }

  start();
})();
