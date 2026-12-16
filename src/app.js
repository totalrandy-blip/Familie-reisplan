// Familie Reisplan — shared trip planner backed by Firebase Firestore, with an AI travel assistant
// "Tiago" (Claude, reached through our own Cloudflare Worker in worker/joao-worker.js, which holds the
// API key and checks Firebase Auth + App Check).
// Source file; bundled into ../app.js with `npm run build` (build.sh).
//
// Note: this file was reconstructed on 2026-12-11 from the published app.js, because the source
// in the repo had not been updated since October. Always edit this file and rebuild.
import { initializeApp } from "firebase/app";
import { getAuth, onAuthStateChanged, signInAnonymously, connectAuthEmulator } from "firebase/auth";
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  collection,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  limit,
  writeBatch,
  serverTimestamp,
  deleteField,
  Timestamp,
  connectFirestoreEmulator,
} from "firebase/firestore";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, getToken } from "firebase/app-check";

var $ = (r) => document.getElementById(r),
  DAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"],
  DAYS_FULL = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"],
  MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"],
  FRESH_MS = 6 * 3600 * 1e3,
  DEBOUNCE = 600,
  state = { info: null, days: {}, ideas: [], checks: [], checksReady: !1, ready: !1 },
  db = null,
  uid = null,
  parse = (r) => {
    let [e, t, n] = r.split("-").map(Number);
    return new Date(Date.UTC(e, t - 1, n));
  },
  iso = (r) => r.toISOString().slice(0, 10),
  short = (r) => r.getUTCDate() + " " + MONTHS[r.getUTCMonth()],
  newId = () => Math.random().toString(36).slice(2, 10);
function el(r, e, ...t) {
  let n = document.createElement(r);
  for (let s in e || {}) {
    let i = e[s];
    i == null ||
      i === !1 ||
      (s === "class"
        ? (n.className = i)
        : s.startsWith("on")
          ? n.addEventListener(s.slice(2), i)
          : n.setAttribute(s, i === !0 ? "" : i));
  }
  for (let s of t) s != null && n.append(s.nodeType ? s : document.createTextNode(String(s)));
  return n;
}
function showBanner(r) {
  let e = $("banner");
  ((e.textContent = r || ""), (e.hidden = !r));
}
function setStatus(r) {
  $("saveStatus").textContent = r;
}
var store = {
    get(r) {
      try {
        return localStorage.getItem(r);
      } catch {
        return null;
      }
    },
    set(r, e) {
      try {
        localStorage.setItem(r, e);
      } catch {}
    },
  },
  validName = (r) => /^\p{L}[\p{L} .'\-]{0,29}$/u.test(String(r || "").trim()),
  myName = (store.get("reisplan.name") || "").trim();
validName(myName) || (myName = "");
var me = () => myName || "Iemand";
function renderWho() {
  let r = $("whoami");
  ((r.hidden = !db), (r.textContent = myName ? "Jij bent " + myName + " \xB7 wijzig" : "Zet je naam erbij"));
}
function askName() {
  let r = $("nameDlg");
  if ((($("nameInput").value = myName), typeof r.showModal == "function")) r.showModal();
  else {
    let e = prompt("Hoe heet je?", myName);
    e != null && validName(e) && setName(e);
  }
}
function setName(r) {
  ((myName = r.trim().slice(0, 30)),
    store.set("reisplan.name", myName),
    renderWho(),
    refreshStamps(),
    renderIdeas());
}
$("whoami").addEventListener("click", askName);
$("nameForm").addEventListener("submit", (r) => {
  let e = $("nameInput").value.trim();
  if (!validName(e)) {
    (r.preventDefault(), ($("nameErr").hidden = !1), $("nameInput").focus());
    return;
  }
  (($("nameErr").hidden = !0), setName(e));
});
$("nameInput").addEventListener("input", () => {
  $("nameErr").hidden = !0;
});
$("nameCancel").addEventListener("click", () => $("nameDlg").close());
var toMs = (r) => (r == null ? null : typeof r == "number" ? r : r.toMillis ? r.toMillis() : null);
function fmtWhen(r) {
  let e = new Date(r),
    t = new Date(),
    n = String(e.getHours()).padStart(2, "0") + ":" + String(e.getMinutes()).padStart(2, "0"),
    s = (o) => new Date(o.getFullYear(), o.getMonth(), o.getDate()).getTime(),
    i = Math.round((s(t) - s(e)) / 864e5);
  return i === 0
    ? "vandaag " + n
    : i === 1
      ? "gisteren " + n
      : e.getDate() +
        " " +
        MONTHS[e.getMonth()] +
        (e.getFullYear() !== t.getFullYear() ? " " + e.getFullYear() : "") +
        " " +
        n;
}
function setStamp(r, e, t) {
  let n = e && toMs(e.at);
  if (!n) {
    ((r.textContent = ""), delete r.dataset.at, (r.title = ""), r.classList.remove("fresh"));
    return;
  }
  ((r.dataset.at = n), (r.dataset.by = e.by || ""), (r.dataset.verb = t || "gewijzigd"), paintStamp(r));
}
function paintStamp(r) {
  let e = Number(r.dataset.at),
    t = r.dataset.by || "Iemand";
  ((r.textContent = r.dataset.verb + " door " + t + " \xB7 " + fmtWhen(e)),
    (r.title = new Date(e).toLocaleString("nl-NL")),
    r.classList.toggle("fresh", Date.now() - e < FRESH_MS && t !== myName));
}
function refreshStamps() {
  document.querySelectorAll(".stamp[data-at]").forEach(paintStamp);
}
setInterval(refreshStamps, 6e4);
var pendingSaves = 0;
function track(r) {
  return (
    pendingSaves++,
    setStatus("Opslaan\u2026"),
    r
      .then(() => {
        --pendingSaves === 0 && setStatus("Alles opgeslagen");
      })
      .catch((e) => {
        ((pendingSaves = Math.max(0, pendingSaves - 1)),
          console.error(e),
          setStatus("Opslaan lukte niet. Controleer je verbinding en probeer het opnieuw."));
      }),
    r
  );
}
var pendingWrites = new Map();
function debounced(r, e, t) {
  let n = pendingWrites.get(r);
  n && clearTimeout(n.timer);
  let s = () => {
    (pendingWrites.delete(r), track(e()));
  };
  if (t) return s();
  pendingWrites.set(r, { run: e, timer: setTimeout(s, DEBOUNCE) });
}
function flushWrites() {
  for (let [r, e] of [...pendingWrites]) (clearTimeout(e.timer), pendingWrites.delete(r), track(e.run()));
}
window.addEventListener("pagehide", flushWrites);
document.addEventListener("visibilitychange", () => {
  document.visibilityState === "hidden" && flushWrites();
});
var dayRef = (r) => doc(db, "days", r);
function saveDayField(r, e, t) {
  debounced("d:" + r + ":" + e, () =>
    setDoc(dayRef(r), { [e]: t, meta: { [e]: { at: serverTimestamp(), by: me() } } }, { merge: !0 }),
  );
}
function saveItemField(r, e, t, n) {
  debounced("i:" + r + ":" + e + ":" + t, () =>
    setDoc(dayRef(r), { items: { [e]: { [t]: n, at: serverTimestamp(), by: me() } } }, { merge: !0 }),
  );
}
function tripDates() {
  let r = state.info;
  if (!r || !r.start || !r.end) return [];
  let e = parse(r.start),
    t = parse(r.end);
  if (t < e) return [];
  let n = [];
  for (let s = new Date(e); s <= t && n.length < 92; s.setUTCDate(s.getUTCDate() + 1)) n.push(new Date(s));
  return n;
}
function renderTrip() {
  let r = state.info || {};
  (($("tTitle").textContent = r.title || (r.dest ? "Naar " + r.dest : "Waar gaan we heen?")),
    ($("tEyebrow").textContent = r.dest ? "Ons reisplan \xB7 " + r.dest : "Ons reisplan"));
  let e = tripDates();
  if (e.length) {
    let i = e[0],
      o = e[e.length - 1];
    $("tRoute").textContent =
      DAYS[i.getUTCDay()] +
      " " +
      short(i) +
      " " +
      i.getUTCFullYear() +
      "  \u2192  " +
      DAYS[o.getUTCDay()] +
      " " +
      short(o) +
      " " +
      o.getUTCFullYear() +
      "  \xB7  " +
      e.length +
      " dagen";
    let a = new Date(),
      c = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()),
      l = Math.round((i - c) / 864e5),
      h = Math.round((o - c) / 864e5);
    l > 0
      ? (($("tCount").textContent = l),
        ($("tCountLbl").textContent = l === 1 ? "dag tot vertrek" : "dagen tot vertrek"))
      : h >= 0
        ? (($("tCount").textContent = "Dag " + (1 - l)), ($("tCountLbl").textContent = "we zijn onderweg!"))
        : (($("tCount").textContent = "\u2713"), ($("tCountLbl").textContent = "weer thuis"));
  } else
    (($("tRoute").textContent = state.ready
      ? "Vul de bestemming en de data in om te beginnen."
      : "Even laden\u2026"),
      ($("tCount").textContent = "\u2013"),
      ($("tCountLbl").textContent = "dagen tot vertrek"));
  let t = $("tStay");
  ((t.textContent = r.stay ? "Ons verblijf: " + r.stay : ""),
    (t.hidden = !r.stay),
    setStamp($("tripStamp"), r.meta, "Reis gewijzigd"));
  let n = document.activeElement;
  for (let [i, o] of [
    ["fTitle", "title"],
    ["fDest", "dest"],
    ["fStart", "start"],
    ["fEnd", "end"],
    ["fStay", "stay"],
    ["fMaps", "mapsUrl"],
  ])
    n !== $(i) && ($(i).value = r[o] || "");
  let s = $("mapsLink");
  r.mapsUrl && /^https:\/\//.test(r.mapsUrl) ? ((s.href = r.mapsUrl), (s.hidden = !1)) : (s.hidden = !0);
}
var dayEls = {},
  renderedDates = "",
  focusNext = null;
function autosize(r) {
  ((r.style.height = "auto"), (r.style.height = r.scrollHeight + "px"));
}
var resizeTimer;
window.addEventListener("resize", () => {
  (clearTimeout(resizeTimer),
    (resizeTimer = setTimeout(() => document.querySelectorAll(".item textarea").forEach(autosize), 150)));
});
function parseTime(r) {
  let e = String(r || "")
    .trim()
    .match(/^(\d{1,2})(?:[:.u](\d{2})?)?$/i);
  if (!e) return null;
  let t = +e[1],
    n = e[2] ? +e[2] : 0;
  return t < 24 && n < 60 ? t * 60 + n : null;
}
var editingTime = {};
function nextOrder(r) {
  let e = sortedItems(r),
    t = (e.length && e[e.length - 1].order) || 0,
    n = e.map((s) => s.order || 0).filter((s) => s > t);
  return n.length ? (t + Math.min(...n)) / 2 : t + 1;
}
var sortedItems = (r) => {
  let e = (state.days[r] && state.days[r].items) || {},
    t = Object.keys(e)
      .map((i) => ({ id: i, ...e[i] }))
      .sort((i, o) => (i.order || 0) - (o.order || 0) || i.id.localeCompare(o.id)),
    n = [],
    s = null;
  for (let i of t) {
    let o = parseTime(i.id in editingTime ? editingTime[i.id] : i.time);
    if (o === null && s) {
      s.items.push(i);
      continue;
    }
    ((s = { t: o, seq: n.length, items: [i] }), n.push(s));
  }
  return (n.sort((i, o) => (i.t ?? -1) - (o.t ?? -1) || i.seq - o.seq), n.flatMap((i) => i.items));
};
function deleteButton(r, e) {
  let t = null,
    n = el(
      "button",
      {
        type: "button",
        class: "x",
        "aria-label": r,
        title: r,
        onclick: () => {
          if (t) {
            (clearTimeout(t), (t = null), e());
            return;
          }
          ((n.textContent = "Wis?"),
            n.classList.add("confirm"),
            (t = setTimeout(() => {
              ((t = null), (n.textContent = "\xD7"), n.classList.remove("confirm"));
            }, 3e3)));
        },
      },
      "\xD7",
    );
  return n;
}
function renderItems(r) {
  let e = dayEls[r],
    t = sortedItems(r),
    n = !db,
    s = t.map((o) => o.id).join(",");
  if (s !== e.order) {
    let o = document.activeElement,
      a = o && o.id,
      c = o && o.selectionStart;
    ((e.order = s), (e.els = {}), e.list.replaceChildren());
    for (let l of t) {
      let h = r + "-" + l.id,
        d = el("input", {
          id: "tm-" + h,
          class: "t",
          maxlength: "12",
          placeholder: "--:--",
          "aria-label": "Tijd",
          disabled: n,
          onfocus: (O) => {
            editingTime[l.id] = O.target.value;
          },
          onblur: () => {
            (delete editingTime[l.id], setTimeout(() => dayEls[r] && renderItems(r), 0));
          },
          oninput: (O) => saveItemField(r, l.id, "time", O.target.value.slice(0, 12)),
        }),
        p = el("textarea", {
          id: "tx-" + h,
          rows: "1",
          maxlength: "300",
          placeholder: "Wat gaan we doen?",
          "aria-label": "Activiteit",
          disabled: n,
          oninput: (O) => {
            (autosize(O.target), saveItemField(r, l.id, "text", O.target.value.slice(0, 300)));
          },
        }),
        _ = deleteButton("Activiteit verwijderen", () =>
          track(updateDoc(dayRef(r), { ["items." + l.id]: deleteField() })),
        );
      n && (_.disabled = !0);
      let b = el("span", { class: "stamp" }),
        rt = el("div", { class: "route-row" });
      ((d.value = l.time || ""),
        (p.value = l.text || ""),
        (e.els[l.id] = { t: d, tx: p, st: b, rt }),
        e.list.append(el("div", { class: "item" }, d, p, _, rt, b)));
    }
    if (
      (e.list.append(
        el(
          "button",
          {
            type: "button",
            class: "add-item",
            disabled: n || t.length >= 40,
            onclick: () => {
              let l = newId();
              ((focusNext = "tx-" + r + "-" + l),
                track(
                  setDoc(
                    dayRef(r),
                    {
                      items: {
                        [l]: { order: nextOrder(r), time: "", text: "", at: serverTimestamp(), by: me() },
                      },
                    },
                    { merge: !0 },
                  ),
                ));
            },
          },
          "+ Activiteit",
        ),
      ),
      a)
    ) {
      let l = $(a);
      if (l && l !== o) {
        l.focus();
        try {
          l.setSelectionRange(c, c);
        } catch {}
      }
    }
  }
  let i = document.activeElement;
  for (let o of t) {
    let a = e.els[o.id];
    a &&
      (i !== a.t && !pendingWrites.has("i:" + r + ":" + o.id + ":time") && (a.t.value = o.time || ""),
      i !== a.tx && !pendingWrites.has("i:" + r + ":" + o.id + ":text") && (a.tx.value = o.text || ""),
      autosize(a.tx),
      updRoute(a, r, o),
      setStamp(a.st, o.at ? { at: o.at, by: o.by } : null));
  }
  if (focusNext) {
    let o = $(focusNext);
    o && (o.focus(), (focusNext = null));
  }
}
function renderDays() {
  let r = tripDates(),
    e = $("days"),
    t = r.map(iso).join(",");
  if ((($("dayCount").textContent = r.length ? r.length + " dagen" : ""), t !== renderedDates)) {
    ((renderedDates = t), e.replaceChildren());
    for (let a in dayEls) delete dayEls[a];
    if (!r.length) {
      state.ready &&
        e.append(
          el(
            "div",
            { class: "empty" },
            "Zodra de vertrek- en terugdatum er staan, verschijnt hier elke dag van de reis. Per dag zet je zoveel activiteiten als je wilt.",
          ),
        );
      return;
    }
    let s = new Date(),
      i = iso(new Date(Date.UTC(s.getFullYear(), s.getMonth(), s.getDate()))),
      o = !db;
    r.forEach((a, c) => {
      let l = iso(a),
        h = el("input", {
          id: "dt-" + l,
          class: "day-title",
          maxlength: "80",
          placeholder: "Thema van de dag",
          "aria-label": "Thema van de dag",
          disabled: o,
          oninput: (O) => saveDayField(l, "title", O.target.value.slice(0, 80)),
        }),
        d = el("span", { class: "stamp" }),
        p = el(
          "a",
          {
            class: "mapbtn",
            target: "_blank",
            rel: "noopener",
            "aria-label": "Open deze dag in Google Maps",
          },
          icon(ICON_PIN),
          "Kaart",
        ),
        _ = el("input", {
          id: "mq-" + l,
          class: "mapq",
          maxlength: "120",
          "aria-label": "Plaats op de kaart voor deze dag",
          disabled: o,
          oninput: (O) => {
            ((p.href = mapsUrl(l, O.target.value)), saveDayField(l, "map", O.target.value.slice(0, 120)));
          },
        }),
        b = el("div", { class: "items" }),
        dr = el("div", { class: "route-row day-route" });
      ((dayEls[l] = { title: h, titleSt: d, mapq: _, mapLink: p, dayRoute: dr, list: b, order: null, els: {} }),
        e.append(
          el(
            "article",
            { class: "day" + (l === i ? " today" : ""), id: "day-" + l },
            el(
              "div",
              { class: "day-date" },
              el("span", { class: "n" }, "Dag " + (c + 1)),
              el("span", { class: "d" }, short(a)),
              el("span", { class: "w" }, DAYS_FULL[a.getUTCDay()]),
              el(
                "button",
                {
                  type: "button",
                  class: "totop",
                  "aria-label": "Terug naar boven",
                  title: "Terug naar boven",
                  onclick: () => window.scrollTo({ top: 0, behavior: "smooth" }),
                },
                icon(ICON_UP),
              ),
            ),
            el(
              "div",
              { class: "day-fields" },
              el(
                "div",
                { class: "day-top" },
                el("div", { class: "field" }, h, d),
                el("div", { class: "maprow" }, _, p),
                dr,
              ),
              b,
            ),
          ),
        ));
    });
  }
  let n = document.activeElement;
  for (let s in dayEls) {
    let i = state.days[s] || {},
      o = dayEls[s],
      a = i.meta || {};
    (n !== o.title && !pendingWrites.has("d:" + s + ":title") && (o.title.value = i.title || ""),
      setStamp(o.titleSt, a.title),
      n !== o.mapq && !pendingWrites.has("d:" + s + ":map") && (o.mapq.value = i.map || ""),
      (o.mapq.placeholder = mapQuery(s)),
      (o.mapLink.href = mapsUrl(s, o.mapq.value)),
      updDayRoute(o, s),
      renderItems(s));
  }
  renderWeek(r);
}
var MAP_HINTS = {
  "2026-10-16": "Amsterdam Airport Schiphol",
  "2026-10-17": "Tsim Sha Tsui, Hong Kong",
  "2026-10-18": "Victoria Peak, Hong Kong",
  "2026-10-19": "Ngong Ping, Lantau Island, Hong Kong",
  "2026-10-20": "Ocean Park Hong Kong",
  "2026-10-21": "Mong Kok, Hong Kong",
  "2026-10-22": "Macau",
  "2026-10-23": "West Kowloon Cultural District, Hong Kong",
};
function mapQuery(r) {
  if (MAP_HINTS[r]) return MAP_HINTS[r];
  let e = state.days[r] || {},
    t = (state.info && state.info.dest) || "";
  return [e.title, t].filter(Boolean).join(", ") || t;
}
var inCity = (p) => (/lisbo|lissab|sintra|cascais|almada/i.test(p) ? p : p + ", Lisboa"),
  routeUrl = (place) => {
    let stay = ((state.info && state.info.stay) || "").trim();
    return (
      "https://www.google.com/maps/dir/?api=1" +
      (stay ? "&origin=" + encodeURIComponent(inCity(stay)) : "") +
      "&destination=" +
      encodeURIComponent(inCity(place))
    );
  };
function editPlace(r, id) {
  let it = ((state.days[r] || {}).items || {})[id] || {},
    v = prompt(
      "Welke plek hoort bij deze activiteit? Bijvoorbeeld: Pastéis de Belém. Laat leeg om de route weg te halen.",
      it.place || "",
    );
  v !== null &&
    track(
      setDoc(
        dayRef(r),
        { items: { [id]: { place: v.trim().slice(0, 120), at: serverTimestamp(), by: me() } } },
        { merge: !0 },
      ),
    );
}
var MAPS_LINK = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps)\//i;
function editDayRoute(r) {
  let v = prompt(
    "Plak hier een Google Maps-link met de route van deze dag (begint met https://maps.app.goo.gl/ of https://www.google.com/maps/). Laat leeg om de link weg te halen.",
    (state.days[r] || {}).routeUrl || "",
  );
  if (v === null) return;
  if (((v = v.trim()), v && !MAPS_LINK.test(v))) {
    alert("Dat lijkt geen Google Maps-link. Kopieer de link via Delen in Google Maps.");
    return;
  }
  track(
    setDoc(dayRef(r), { routeUrl: v.slice(0, 300), meta: { routeUrl: { at: serverTimestamp(), by: me() } } }, { merge: !0 }),
  );
}
function updDayRoute(o, r) {
  let u = ((state.days[r] || {}).routeUrl || "").trim();
  if (o.routeShown === u) return;
  ((o.routeShown = u),
    o.dayRoute.replaceChildren(
      ...(u && MAPS_LINK.test(u)
        ? [
            el(
              "a",
              { class: "route", href: u, target: "_blank", rel: "noopener", title: "Open de route van deze dag in Google Maps" },
              icon(ICON_ROUTE),
              el("span", null, "Route van de dag"),
            ),
          ]
        : []),
      el("button", { type: "button", class: "route-set", disabled: !db, onclick: () => editDayRoute(r) }, u ? "wijzig" : "+ routelink"),
    ));
}
var ICON_ROUTE = "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a4 4 0 0 1 4-4h2M18 9v6a4 4 0 0 1-4 4h-2";
function updRoute(a, r, o) {
  let place = (o.place || "").trim();
  if (a.place === place && a.stay === ((state.info && state.info.stay) || "")) return;
  ((a.place = place), (a.stay = (state.info && state.info.stay) || ""));
  let btn = el(
    "button",
    { type: "button", class: "route-set", disabled: !db, onclick: () => editPlace(r, o.id) },
    place ? "wijzig" : "+ plek",
  );
  a.rt.replaceChildren(
    ...(place
      ? [
          el(
            "a",
            {
              class: "route",
              href: routeUrl(place),
              target: "_blank",
              rel: "noopener",
              title: "Route vanaf het hotel naar " + place,
              "aria-label": "Route vanaf het hotel naar " + place,
            },
            icon("M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"),
            el("span", null, place),
          ),
        ]
      : []),
    btn,
  );
}
var mapsUrl = (r, e) =>
    "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent((e || "").trim() || mapQuery(r)),
  DAY_PILLS = { "2026-10-19": "feestdag" },
  icon = (r) => {
    let e = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    (e.setAttribute("viewBox", "0 0 24 24"), e.setAttribute("aria-hidden", "true"));
    let t = document.createElementNS("http://www.w3.org/2000/svg", "path");
    return (
      t.setAttribute("d", r),
      t.setAttribute("fill", "none"),
      t.setAttribute("stroke", "currentColor"),
      t.setAttribute("stroke-width", "2"),
      t.setAttribute("stroke-linecap", "round"),
      t.setAttribute("stroke-linejoin", "round"),
      e.append(t),
      e
    );
  },
  ICON_UP = "M12 19V5M5 12l7-7 7 7",
  ICON_PIN =
    "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  ICON_CLOCK = "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  ICON_PLANE =
    "M10.5 19.5 12 15l-5-2-2.5 1.5L3 13l3.5-2.5L5 6l1.5-.5L11 9l5-4.5c1-.8 2.5-.5 3 .5s.3 2-.5 3L14 12.5l4.5 4.5-.5 1.5-4.5-1.5L11 21z";
var weekScrolled = !1;
function firstTime(r) {
  let e = sortedItems(r).filter((t) => /^\d{1,2}[:.]\d{2}$/.test((t.time || "").trim()));
  return e.length ? e.map((t) => t.time.trim().replace(".", ":").padStart(5, "0")).sort()[0] : "";
}
function renderWeek(r) {
  let e = $("week"),
    t = $("weekTiles");
  if (!r.length) {
    e.hidden = !0;
    return;
  }
  e.hidden = !1;
  let n = new Date(),
    s = iso(new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())));
  if (
    (t.style.setProperty("--n", r.length),
    t.replaceChildren(
      ...r.map((i, o) => {
        let a = iso(i),
          c = state.days[a] || {},
          l = o === 0 || o === r.length - 1,
          h = firstTime(a);
        return el(
          "button",
          {
            type: "button",
            class: "tile" + (a === s ? " today" : ""),
            "aria-label": DAYS_FULL[i.getUTCDay()] + " " + short(i) + ": " + (c.title || "nog geen thema"),
            onclick: () => {
              let p = $("day-" + a);
              p && p.scrollIntoView({ behavior: "smooth", block: "start" });
            },
          },
          el("span", { class: "dw" }, DAYS[i.getUTCDay()] + (a === s ? " \xB7 vandaag" : "")),
          el("span", { class: "dn" }, i.getUTCDate()),
          el("span", { class: "tt" }, c.title || "Nog geen thema"),
          DAY_PILLS[a] ? el("span", { class: "pill" }, DAY_PILLS[a]) : null,
          h ? el("span", { class: "mt" }, icon(l ? ICON_PLANE : ICON_CLOCK), h) : null,
        );
      }),
    ),
    !weekScrolled)
  ) {
    let i = t.querySelector(".tile.today");
    i &&
      ((weekScrolled = !0),
      (t.scrollLeft = i.getBoundingClientRect().left - t.getBoundingClientRect().left + t.scrollLeft - 12));
  }
}
var heartIcon = () => {
    let r = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    (r.setAttribute("viewBox", "0 0 24 24"), r.setAttribute("aria-hidden", "true"));
    let e = document.createElementNS("http://www.w3.org/2000/svg", "path");
    return (
      e.setAttribute(
        "d",
        "M12 20.5S3.5 15.3 3.5 9.3A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 8.5 1.9c0 6-8.5 11.2-8.5 11.2z",
      ),
      e.setAttribute("fill", "currentColor"),
      r.append(e),
      r
    );
  },
  confirmDelete = new Set();
function renderIdeas() {
  let r = $("ideas"),
    e = state.ideas
      .map((n) => ({ ...n, voters: Object.entries(n.votes || {}).filter(([, s]) => s) }))
      .sort((n, s) => s.voters.length - n.voters.length || (toMs(n.order) || 0) - (toMs(s.order) || 0));
  if (
    (($("ideaCount").textContent = e.length ? e.length + (e.length === 1 ? " idee" : " idee\xEBn") : ""),
    r.replaceChildren(),
    !e.length)
  ) {
    state.ready &&
      r.append(
        el(
          "li",
          { class: "empty", style: "list-style:none" },
          "Nog geen wensen. Iedereen kan een idee toevoegen en op de leukste idee\xEBn stemmen; de populairste staan bovenaan.",
        ),
      );
    return;
  }
  let t = e[0].voters.length;
  for (let n of e) {
    let s = !!(uid && n.votes && n.votes[uid]),
      i = n.voters.map(([, l]) => (typeof l == "string" ? l : "Iemand")),
      o = el("span", { class: "stamp" });
    setStamp(o, n.at && n.by ? { at: n.at, by: n.by } : null, "Toegevoegd");
    let a = el("div", { class: "idea-meta" }, o);
    db &&
      !confirmDelete.has(n.id) &&
      a.append(
        el(
          "button",
          {
            type: "button",
            class: "linkbtn",
            title: "Zet dit op de checklist en haal het van de wensenlijst",
            onclick: () => moveIdeaToChecklist(n),
          },
          "Naar checklist",
        ),
      );
    db &&
      (confirmDelete.has(n.id)
        ? a.append(
            el(
              "button",
              {
                type: "button",
                class: "linkbtn danger",
                onclick: () => {
                  (confirmDelete.delete(n.id), track(deleteDoc(doc(db, "ideas", n.id))));
                },
              },
              "Ja, verwijder",
            ),
            el(
              "button",
              {
                type: "button",
                class: "linkbtn",
                onclick: () => {
                  (confirmDelete.delete(n.id), renderIdeas());
                },
              },
              "Annuleer",
            ),
          )
        : a.append(
            el(
              "button",
              {
                type: "button",
                class: "linkbtn",
                onclick: () => {
                  (confirmDelete.add(n.id), renderIdeas());
                },
              },
              "Verwijder",
            ),
          ));
    let c = el(
      "button",
      {
        type: "button",
        class: "vote",
        "aria-pressed": s ? "true" : "false",
        disabled: !(db && uid),
        "aria-label": (s ? "Stem intrekken voor " : "Stem op ") + (n.title || "idee"),
        onclick: () =>
          track(updateDoc(doc(db, "ideas", n.id), { ["votes." + uid]: s ? deleteField() : me() })),
      },
      heartIcon(),
      el("span", { class: "c" }, n.voters.length),
    );
    r.append(
      el(
        "li",
        { class: "idea" + (t > 0 && n.voters.length === t ? " top" : "") },
        el(
          "div",
          null,
          el("div", { class: "idea-title" }, n.title || ""),
          n.note ? el("div", { class: "idea-note" }, n.note) : null,
          i.length ? el("div", { class: "voters" }, "\u2665 " + i.join(", ")) : null,
          a,
        ),
        c,
      ),
    );
  }
}
$("editTrip").addEventListener("click", () => {
  let r = $("setup");
  ((r.hidden = !r.hidden),
    $("editTrip").setAttribute("aria-expanded", String(!r.hidden)),
    r.hidden || $("fDest").focus());
});
$("setup").addEventListener("submit", (r) => {
  if ((r.preventDefault(), !db)) return;
  let e = $("fStart").value,
    t = $("fEnd").value;
  if (e && t && t < e) {
    showBanner("De terugdatum ligt v\xF3\xF3r de vertrekdatum. Pas een van de twee aan.");
    return;
  }
  if (e && t && (parse(t) - parse(e)) / 864e5 > 90) {
    showBanner("Een reis kan hier maximaal 90 dagen duren.");
    return;
  }
  showBanner("");
  let n = $("fMaps").value.trim();
  (track(
    setDoc(doc(db, "trip", "info"), {
      title: $("fTitle").value.trim().slice(0, 80),
      dest: $("fDest").value.trim().slice(0, 80),
      start: e,
      end: t,
      stay: $("fStay").value.trim().slice(0, 160),
      mapsUrl: /^https:\/\//.test(n) ? n.slice(0, 600) : "",
      meta: { at: serverTimestamp(), by: me() },
    }),
  ),
    ($("setup").hidden = !0),
    $("editTrip").setAttribute("aria-expanded", "false"));
});
$("addIdea").addEventListener("submit", (r) => {
  if ((r.preventDefault(), !db)) return;
  let e = $("iTitle").value.trim();
  if (!e) {
    $("iTitle").focus();
    return;
  }
  let t = newId();
  (track(
    setDoc(doc(db, "ideas", t), {
      title: e.slice(0, 100),
      note: $("iNote").value.trim().slice(0, 200),
      by: me(),
      byUid: uid,
      votes: uid ? { [uid]: me() } : {},
      order: Date.now(),
      at: serverTimestamp(),
    }),
  ),
    ($("iTitle").value = ""),
    ($("iNote").value = ""),
    $("iTitle").focus());
});

// ---------- checklist ----------
// Separate shared to-do list (packing, documents, bookings). Collection "checklist":
// { text, done, order, at, by, doneAt?, doneBy? }
function addCheck(text, author) {
  let t = String(text || "")
    .trim()
    .slice(0, 120);
  if (!t) return null;
  return setDoc(doc(db, "checklist", newId()), {
    text: t,
    done: !1,
    order: Date.now(),
    at: serverTimestamp(),
    by: author || me(),
  });
}
function toggleCheck(c, done) {
  return updateDoc(
    doc(db, "checklist", c.id),
    done
      ? { done: !0, doneAt: serverTimestamp(), doneBy: me() }
      : { done: !1, doneAt: deleteField(), doneBy: deleteField() },
  );
}
function moveIdeaToChecklist(n) {
  let b = writeBatch(db);
  (b.set(doc(db, "checklist", newId()), {
    text: String(n.title || "")
      .trim()
      .slice(0, 120),
    note: String(n.note || "")
      .trim()
      .slice(0, 200),
    done: !1,
    order: Date.now(),
    at: serverTimestamp(),
    by: me(),
  }),
    b.delete(doc(db, "ideas", n.id)),
    track(b.commit()));
}
function renderChecks() {
  let list = $("checks"),
    items = [...state.checks].sort((a, b) => (toMs(a.order) || 0) - (toMs(b.order) || 0)),
    open = items.filter((c) => !c.done),
    done = items.filter((c) => c.done);
  (($("checkCount").textContent = items.length ? done.length + " van " + items.length + " klaar" : ""),
    ($("checkBar").style.width = items.length ? (100 * done.length) / items.length + "%" : "0"),
    list.replaceChildren());
  if (!items.length) {
    state.checksReady &&
      list.append(
        el(
          "li",
          { class: "empty", style: "list-style:none" },
          "Nog niets op de checklist. Zet hier alles wat geregeld of ingepakt moet worden, en vink het af als het klaar is.",
        ),
      );
    return;
  }
  let row = (c) => {
    let box = el("input", {
        type: "checkbox",
        "aria-label": (c.done ? "Niet meer afgevinkt: " : "Afvinken: ") + c.text,
        disabled: !db,
        onchange: (ev) => track(toggleCheck(c, ev.target.checked)),
      }),
      st = el("span", { class: "stamp" });
    ((box.checked = !!c.done),
      c.done && c.doneAt
        ? setStamp(st, { at: c.doneAt, by: c.doneBy }, "Afgevinkt")
        : setStamp(st, c.at && c.by ? { at: c.at, by: c.by } : null, "Toegevoegd"));
    let x = deleteButton("Punt verwijderen", () => track(deleteDoc(doc(db, "checklist", c.id))));
    return (
      db || (x.disabled = !0),
      el(
        "li",
        { class: "check" + (c.done ? " done" : "") },
        box,
        el(
          "div",
          null,
          el("div", { class: "check-text" }, c.text || ""),
          c.note ? el("div", { class: "check-note" }, c.note) : null,
          st,
        ),
        x,
      )
    );
  };
  (open.forEach((c) => list.append(row(c))),
    done.length &&
      (list.append(el("li", { class: "checks-sub" }, "Klaar")), done.forEach((c) => list.append(row(c)))));
}
$("addCheck").addEventListener("submit", (r) => {
  if ((r.preventDefault(), !db)) return;
  let p = addCheck($("cText").value);
  if (!p) {
    $("cText").focus();
    return;
  }
  (track(p), ($("cText").value = ""), $("cText").focus());
});
function setDisabled(r) {
  [
    "fTitle",
    "fDest",
    "fStart",
    "fEnd",
    "fStay",
    "fMaps",
    "saveTrip",
    "iTitle",
    "iNote",
    "iAdd",
    "cText",
    "cAdd",
  ].forEach((e) => ($(e).disabled = r));
}
function renderNet() {
  let r = $("netpill");
  ((r.hidden = navigator.onLine),
    (r.textContent =
      "Offline: je wijzigingen worden bewaard en gesynchroniseerd zodra je weer verbinding hebt"));
}
window.addEventListener("online", renderNet);
window.addEventListener("offline", renderNet);
renderNet();
async function seedOnce() {
  if (!navigator.onLine) return;
  let [r, e] = await Promise.all([
    getDocs(query(collection(db, "days"), limit(1))),
    getDocs(query(collection(db, "ideas"), limit(1))),
  ]);
  if (!r.empty || !e.empty) return;
  let t = await fetch("seed.json", { cache: "no-store" });
  if (!t.ok) return;
  let n = await t.json(),
    s = (a) => (a && typeof a.at == "number" ? { ...a, at: Timestamp.fromMillis(a.at) } : a),
    i = writeBatch(db);
  (await getDoc(doc(db, "trip", "info"))).exists() ||
    i.set(doc(db, "trip", "info"), { ...n.trip, meta: s(n.trip.meta) });
  for (let [a, c] of Object.entries(n.days)) {
    let l = {};
    for (let [d, p] of Object.entries(c.items || {})) l[d] = s(p);
    let h = {};
    for (let [d, p] of Object.entries(c.meta || {})) h[d] = s(p);
    i.set(doc(db, "days", a), { ...c, items: l, meta: h });
  }
  for (let [a, c] of Object.entries(n.ideas)) i.set(doc(db, "ideas", a), s(c));
  (i.set(doc(db, "meta", "seeded"), { at: serverTimestamp() }), await i.commit());
}
function listen() {
  let r = (t) => {
      (console.error(t), showBanner("De verbinding met het plan is weggevallen. Herlaad de pagina."));
    },
    e = { serverTimestamps: "estimate" };
  (onSnapshot(
    doc(db, "trip", "info"),
    (t) => {
      ((state.info = t.exists() ? t.data(e) : null),
        (state.ready = !0),
        renderTrip(),
        renderDays(),
        !state.info &&
          $("setup").hidden &&
          (($("setup").hidden = !1), $("editTrip").setAttribute("aria-expanded", "true")));
    },
    r,
  ),
    onSnapshot(
      collection(db, "days"),
      (t) => {
        let n = {};
        (t.docs.forEach((s) => (n[s.id] = s.data(e))), (state.days = n), renderDays());
      },
      r,
    ),
    onSnapshot(
      collection(db, "ideas"),
      (t) => {
        ((state.ideas = t.docs.map((n) => ({ id: n.id, ...n.data(e) }))), renderIdeas());
      },
      r,
    ),
    onSnapshot(
      collection(db, "checklist"),
      (t) => {
        ((state.checks = t.docs.map((n) => ({ id: n.id, ...n.data(e) }))),
          (state.checksReady = !0),
          renderChecks());
      },
      (t) => {
        (console.error(t),
          ($("checkCount").textContent = ""),
          $("checks").replaceChildren(
            el(
              "li",
              { class: "empty", style: "list-style:none" },
              /permission/i.test(String(t && (t.code || t.message)))
                ? "De checklist is nog niet aangezet in Firebase: de databaseregels moeten nog worden bijgewerkt (zie README)."
                : "De checklist kon niet laden. Herlaad de pagina.",
            ),
          ));
      },
    ));
}
renderTrip();
renderDays();
setDisabled(!0);
var AI_DAILY_LIMIT = 60,
  ai = { url: "", appCheck: null, auth: null, system: "", lastPlan: "", history: [], pending: null, queued: [], busy: !1 },
  dayLabel = (r) => {
    let e = parse(r);
    return DAYS[e.getUTCDay()] + " " + short(e);
  },
  tripIsos = () => tripDates().map(iso);
function systemPrompt() {
  let r = state.info || {},
    e = new Intl.DateTimeFormat("nl-NL", {
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date()),
    t = [
      'Je bent Tiago, de reisassistent in de app "Familie Reisplan" van een Nederlands gezin. Je praat met ' +
        (myName || "een gezinslid") +
        ".",
      "Je persoonlijkheid: een hartelijke, rustige Lissabonner van in de vijftig, geboren in Alfama, met liefde voor de stad, pastéis de nata en fado. Je antwoordt in helder Nederlands, maar je gebruikt graag Portugese woorden en uitdrukkingen: begin bijvoorbeeld met olá, bom dia of boa tarde, en strooi woorden door je antwoord als obrigado, com certeza, claro, vamos lá, devagar devagar, que bom, saudade, boa viagem. Noem dingen ook bij hun Portugese naam (een tasca, een miradouro, een bica, een pastelaria, de elétrico) en zet de eerste keer kort tussen haakjes wat het betekent. Een paar Portugese woorden per antwoord, zodat het gezellig blijft en goed te volgen is; behulpzaam en praktisch gaat voor.",
      "Antwoord kort en praktisch, in de taal van de vraag (meestal Nederlands). Gebruik geen tabellen.",
      "Baseer je op het reisplan in het gesprek; als het later opnieuw wordt meegestuurd, geldt de nieuwste versie. Wees eerlijk als je iets niet zeker weet; actuele zaken (openingstijden, prijzen, dienstregelingen) kunnen veranderd zijn, zeg dan dat ze het even moeten checken.",
      "Als iemand vraagt het plan te wijzigen, gebruik dan de functies. De app vraagt de gebruiker daarna om bevestiging, dus zeg niet dat het al gebeurd is; zeg kort wat je voorstelt.",
      "Tijden altijd als HH:MM (24 uur). Datums als JJJJ-MM-DD en alleen datums van deze reis. Gebruik voor wijzigen/verwijderen precies het id tussen [ ].",
      "",
      "Reis: " +
        (r.title || "") +
        " naar " +
        (r.dest || "") +
        ", van " +
        (r.start || "?") +
        " tot " +
        (r.end || "?") +
        ".",
      r.stay ? "Verblijf (vertrek- en eindpunt van elke dag): " + r.stay + "." : "",
      "",
      "DAGPLAN:",
    ];
  (tripDates().forEach((n, s) => {
    let i = iso(n),
      o = state.days[i] || {};
    t.push(
      "Dag " +
        (s + 1) +
        " \xB7 " +
        i +
        " (" +
        DAYS_FULL[n.getUTCDay()] +
        ") \xB7 thema: " +
        (o.title || "-") +
        " \xB7 kaart: " +
        ((o.map || "").trim() || mapQuery(i)),
    );
    for (let a of sortedItems(i))
      (a.text || a.time || "").trim() &&
        t.push(
          "  [" +
            a.id +
            "] " +
            ((a.time || "").trim() || "--:--") +
            " " +
            (a.text || "").trim() +
            ((a.place || "").trim() ? " \xB7 plek: " + a.place.trim() : ""),
        );
  }),
    t.push("", "WENSENLIJST:"));
  for (let n of state.ideas) {
    let s = Object.values(n.votes || {})
      .filter(Boolean)
      .map((i) => (typeof i == "string" ? i : "iemand"));
    t.push(
      "- " +
        n.title +
        (n.note ? " (" + n.note + ")" : "") +
        (s.length ? " \xB7 stemmen: " + s.join(", ") : ""),
    );
  }
  t.push("", "CHECKLIST (dingen om te regelen of in te pakken):");
  for (let n of state.checks)
    t.push(
      "  [" + n.id + "] " + (n.done ? "[x] " : "[ ] ") + (n.text || "") + (n.note ? " (" + n.note + ")" : ""),
    );
  state.checks.length || t.push("  (leeg)");
  t.push("", "Huidige datum en tijd (op het apparaat van de gebruiker): " + e + ".");
  return t.filter((n) => n !== null).join(`
`);
}
var tool = (name, description, properties, required) => ({
    name,
    description,
    input_schema: { type: "object", properties, required },
  }),
  str = (description) => ({ type: "string", description }),
  AI_TOOLS = [
    tool(
      "add_activity",
      "Voeg een activiteit toe aan een dag van de reis.",
      {
        date: str("Datum JJJJ-MM-DD, een dag van de reis"),
        time: str("Tijd HH:MM, of leeg als er geen tijd is"),
        text: str("Omschrijving van de activiteit"),
        place: str("Naam van de plek voor de routeknop in Google Maps, bijv. 'Pastéis de Belém' (leeg laten als er geen duidelijke plek is)"),
      },
      ["date", "text"],
    ),
    tool(
      "update_activity",
      "Wijzig de tijd en/of tekst van een bestaande activiteit.",
      {
        date: str("Datum JJJJ-MM-DD van de dag"),
        id: str("Het id van de activiteit, zoals tussen [ ] in het plan"),
        time: str("Nieuwe tijd HH:MM"),
        text: str("Nieuwe tekst"),
        place: str("Plek voor de routeknop in Google Maps; lege tekst haalt de route weg"),
      },
      ["date", "id"],
    ),
    tool(
      "delete_activity",
      "Verwijder een activiteit.",
      { date: str("Datum JJJJ-MM-DD van de dag"), id: str("Het id van de activiteit") },
      ["date", "id"],
    ),
    tool(
      "set_day_title",
      "Verander het thema (de titel) van een dag.",
      { date: str("Datum JJJJ-MM-DD van de dag"), title: str("Nieuw thema") },
      ["date", "title"],
    ),
    tool(
      "add_checklist_item",
      "Zet een punt op de checklist (iets dat geregeld of ingepakt moet worden, zoals paspoorten of een adapter). Gebruik dit, niet de wensenlijst, voor taken en inpaklijstjes.",
      { text: str("Het punt, kort") },
      ["text"],
    ),
    tool(
      "check_item",
      "Vink een punt op de checklist af, of zet het terug op niet-klaar.",
      {
        id: str("Het id van het punt, zoals tussen [ ] op de checklist"),
        done: { type: "boolean", description: "true = klaar, false = nog niet klaar" },
      },
      ["id", "done"],
    ),
    tool(
      "add_wish",
      "Zet een idee op de wensenlijst.",
      { title: str("Het idee"), note: str("Korte toelichting") },
      ["title"],
    ),
  ];
function planCall(r) {
  let e = r.args || {},
    t = tripIsos(),
    n = ((e.date && state.days[e.date] && state.days[e.date].items) || {})[e.id],
    s = (i, o) =>
      String(i ?? "")
        .trim()
        .slice(0, o);
  switch (r.name) {
    case "add_activity":
      return t.includes(e.date)
        ? s(e.text, 300)
          ? {
              label:
                "Toevoegen \xB7 " +
                dayLabel(e.date) +
                " \xB7 " +
                (s(e.time, 12) || "--:--") +
                " " +
                s(e.text, 300),
              apply: () =>
                setDoc(
                  dayRef(e.date),
                  {
                    items: {
                      [newId()]: {
                        order: nextOrder(e.date),
                        time: s(e.time, 12),
                        text: s(e.text, 300),
                        place: s(e.place, 120),
                        at: serverTimestamp(),
                        by: aiAuthor(),
                      },
                    },
                  },
                  { merge: !0 },
                ),
            }
          : { error: "lege activiteit" }
        : { error: "onbekende datum " + e.date };
    case "update_activity": {
      if (!n) return { error: "activiteit niet gevonden" };
      let i = {};
      return (
        e.time != null && (i.time = s(e.time, 12)),
        e.text != null && s(e.text, 300) && (i.text = s(e.text, 300)),
        e.place != null && (i.place = s(e.place, 120)),
        Object.keys(i).length
          ? {
              label:
                "Wijzigen \xB7 " +
                dayLabel(e.date) +
                " \xB7 " +
                ((i.time ?? n.time) || "--:--") +
                " " +
                (i.text ?? n.text) +
                (i.place != null ? (i.place ? " \xB7 plek: " + i.place : " \xB7 route weg") : ""),
              apply: () =>
                setDoc(
                  dayRef(e.date),
                  { items: { [e.id]: { ...i, at: serverTimestamp(), by: aiAuthor() } } },
                  { merge: !0 },
                ),
            }
          : { error: "niets om te wijzigen" }
      );
    }
    case "delete_activity":
      return n
        ? {
            label: "Verwijderen \xB7 " + dayLabel(e.date) + " \xB7 " + (n.time || "--:--") + " " + n.text,
            danger: !0,
            apply: () => updateDoc(dayRef(e.date), { ["items." + e.id]: deleteField() }),
          }
        : { error: "activiteit niet gevonden" };
    case "set_day_title":
      return !t.includes(e.date) || !s(e.title, 80)
        ? { error: "ongeldige dag of titel" }
        : {
            label: "Thema \xB7 " + dayLabel(e.date) + " \u2192 " + s(e.title, 80),
            apply: () =>
              setDoc(
                dayRef(e.date),
                { title: s(e.title, 80), meta: { title: { at: serverTimestamp(), by: aiAuthor() } } },
                { merge: !0 },
              ),
          };
    case "add_checklist_item":
      return s(e.text, 120)
        ? { label: "Checklist \xB7 " + s(e.text, 120), apply: () => addCheck(e.text, aiAuthor()) }
        : { error: "leeg punt" };
    case "check_item": {
      let c = state.checks.find((x) => x.id === e.id);
      return c
        ? {
            label: (e.done === !1 ? "Niet meer afgevinkt \xB7 " : "Afvinken \xB7 ") + c.text,
            apply: () => toggleCheck(c, e.done !== !1),
          }
        : { error: "punt niet gevonden" };
    }
    case "add_wish":
      return s(e.title, 100)
        ? {
            label: "Wensenlijst \xB7 " + s(e.title, 100) + (e.note ? " (" + s(e.note, 200) + ")" : ""),
            apply: () =>
              setDoc(doc(db, "ideas", newId()), {
                title: s(e.title, 100),
                note: s(e.note, 200),
                by: aiAuthor(),
                byUid: uid,
                votes: {},
                order: Date.now(),
                at: serverTimestamp(),
              }),
          }
        : { error: "leeg idee" };
    default:
      return { error: "onbekende actie" };
  }
}
var aiAuthor = () => "AI (namens " + me() + ")";
function renderMarkdown(r) {
  let e = document.createDocumentFragment(),
    t = null,
    n = (s) => {
      let i = document.createElement("span");
      return (
        s.split(/(\*\*[^*]+\*\*)/g).forEach((o) => {
          /^\*\*[^*]+\*\*$/.test(o) ? i.append(el("strong", null, o.slice(2, -2))) : i.append(o);
        }),
        i
      );
    };
  for (let s of String(r || "").split(`
`)) {
    let i = s.trimEnd(),
      o = i.match(/^\s*[-*•]\s+(.*)$/);
    if (o) {
      (t || ((t = el("ul")), e.append(t)), t.append(el("li", null, n(o[1]))));
      continue;
    }
    ((t = null), i.trim() && e.append(el("p", null, n(i))));
  }
  return e;
}
function addMsg(r, e) {
  let t = el("div", { class: "msg " + r });
  return (
    typeof e == "string" ? t.append(r === "bot" ? renderMarkdown(e) : e) : t.append(e),
    $("aiLog").append(t),
    ($("aiLog").scrollTop = $("aiLog").scrollHeight),
    t
  );
}
function aiCount(r) {
  let e = "reisplan.ai." + new Date().toISOString().slice(0, 10),
    t = 0;
  try {
    t = +(localStorage.getItem(e) || 0);
  } catch {}
  if (r) {
    t++;
    try {
      localStorage.setItem(e, String(t));
    } catch {}
  }
  return t;
}
function resolvePending(r) {
  let e = ai.pending;
  e &&
    ((ai.pending = null),
    e.card.querySelectorAll("button").forEach((t) => t.remove()),
    (e.card.querySelector(".prop-state").textContent = r === "applied" ? "Toegepast" : "Niet toegepast"),
    ai.queued.push(
      ...e.calls.map((t) => ({
        type: "tool_result",
        tool_use_id: t.id,
        content:
          r === "applied"
            ? "Door de gebruiker bevestigd en toegepast."
            : "Niet toegepast: de gebruiker heeft dit niet bevestigd.",
      })),
    ));
}
var NET_ERR = /Load failed|Failed to fetch|NetworkError|network error|ERR_|timed? ?out/i;
async function callClaude(messages, system) {
  let [idToken, check] = await Promise.all([
      ai.auth.currentUser ? ai.auth.currentUser.getIdToken() : Promise.reject(new Error("niet ingelogd")),
      getToken(ai.appCheck, !1),
    ]),
    res = await fetch(ai.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + idToken,
        "X-Firebase-AppCheck": check.token,
      },
      body: JSON.stringify({ system, messages, tools: AI_TOOLS }),
    }),
    data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let err = new Error((data && data.error) || "HTTP " + res.status);
    throw ((err.status = res.status), err);
  }
  return data;
}
async function ask(r) {
  if (ai.busy || !ai.url || ((r = r.trim()), !r)) return;
  if (aiCount() >= AI_DAILY_LIMIT) {
    addMsg("bot", "Je hebt vandaag het maximale aantal vragen gesteld op dit apparaat. Morgen kan het weer.");
    return;
  }
  (($("aiSuggest").hidden = !0), resolvePending("declined"));
  // The conversation must stay append-only (Claude checks that earlier turns are unchanged), so the
  // instructions are fixed for the whole chat, and the trip plan and current time travel inside the
  // user's message: the plan again only when it has changed.
  let full = systemPrompt(),
    cut = full.indexOf("\nReis: "),
    sys = full.slice(0, cut).trim(),
    lines = full.slice(cut).trim().split("\n"),
    now = lines.pop(),
    plan = lines.join("\n").trim(),
    ctx = [];
  (ai.history.length || ((ai.system = sys), (ai.lastPlan = "")),
    plan !== ai.lastPlan &&
      ctx.push({ type: "text", text: (ai.lastPlan ? "Het reisplan is bijgewerkt. Actuele versie:\n" : "Het reisplan:\n") + plan }),
    ctx.push({ type: "text", text: now }));
  let e = [...ai.queued, ...ctx, { type: "text", text: r }];
  ((ai.queued = []), addMsg("me", r));
  let t = addMsg("bot wait", "Espera, laat me even denken\u2026");
  ((ai.busy = !0), ($("aiSend").disabled = !0));
  try {
    let msgs = [...ai.history, { role: "user", content: e }],
      s;
    for (let tries = 0; ; tries++) {
      try {
        s = await callClaude(msgs, ai.system);
        break;
      } catch (err) {
        // Network hiccup (e.g. Safari "Load failed"): wait a moment and try once more.
        if (tries >= 1 || err.status || !NET_ERR.test(String((err && err.message) || ""))) throw err;
        await new Promise((ok) => setTimeout(ok, 1500));
      }
    }
    if ((aiCount(!0), t.remove(), s.stop_reason === "refusal")) {
      // Claude declined this question: leave it out of the conversation.
      ((ai.queued = e.filter((i) => i.type === "tool_result").concat(ai.queued)),
        addMsg("bot", "Desculpe, daar kan ik je niet mee helpen. Probeer het anders te vragen."));
      return;
    }
    ((ai.history = [...msgs, { role: "assistant", content: s.content || [] }]), (ai.lastPlan = plan));
    let o = (s.content || [])
        .filter((i) => i.type === "text")
        .map((i) => i.text)
        .join("\n\n"),
      a = (s.content || []).filter((i) => i.type === "tool_use").map((i) => ({ id: i.id, name: i.name, args: i.input }));
    (o.trim() && addMsg("bot", o),
      a.length
        ? showProposal(a)
        : o.trim() || addMsg("bot", "Daar heb ik geen antwoord op. Probeer het anders te vragen."));
  } catch (n) {
    (console.error(n), t.remove(), (ai.queued = e.filter((i) => i.type === "tool_result").concat(ai.queued)));
    let s = String((n && n.message) || ""),
      st = n && n.status;
    addMsg(
      "bot",
      navigator.onLine
        ? st === 429
          ? "Desculpe, het is even te druk. Probeer het over een minuutje nog eens."
          : st === 401 || st === 403
            ? "Tiago kon niet controleren dat dit de echte app is. Herlaad de pagina; blijft het, laat het Randy weten.\n\nTechnisch: " + s.slice(0, 300)
            : st === 413
              ? "Ons gesprek is te lang geworden. Herlaad de pagina om opnieuw te beginnen."
              : NET_ERR.test(s) && !st
                ? "Desculpe, de verbinding viel weg voordat ik kon antwoorden. Probeer het nog eens; blijft het, kijk dan of je goed internet hebt (wifi of 4G)."
                : "Desculpe, er ging iets mis. Probeer het nog eens.\n\nTechnisch: " + s.slice(0, 300)
        : "Je bent offline. Tiago werkt alleen met internet.",
    );
  } finally {
    ((ai.busy = !1), ($("aiSend").disabled = !1));
  }
}
function showProposal(r) {
  let e = r.map(planCall),
    t = e.filter((s) => !s.error),
    n = el(
      "div",
      { class: "prop" },
      el(
        "div",
        { class: "prop-head" },
        t.length ? "Voorstel om het plan te wijzigen" : "Dit voorstel kan ik niet uitvoeren",
      ),
      el(
        "ul",
        null,
        ...e.map((s) =>
          el(
            "li",
            { class: s.error ? "bad" : s.danger ? "danger" : "" },
            s.error ? "Overgeslagen: " + s.error : s.label,
          ),
        ),
      ),
      el("div", { class: "prop-state" }),
    );
  if (t.length) {
    let s = el(
        "button",
        {
          type: "button",
          class: "btn",
          onclick: async () => {
            s.disabled = i.disabled = !0;
            try {
              (await Promise.all(t.map((o) => o.apply())),
                resolvePending("applied"),
                setStatus("Alles opgeslagen"));
            } catch (o) {
              (console.error(o),
                (s.disabled = i.disabled = !1),
                (n.querySelector(".prop-state").textContent = "Opslaan lukte niet. Probeer het opnieuw."));
            }
          },
        },
        "Toepassen",
      ),
      i = el(
        "button",
        {
          type: "button",
          class: "btn ghost",
          onclick: () => {
            resolvePending("declined");
          },
        },
        "Niet doen",
      );
    n.append(el("div", { class: "prop-actions" }, s, i));
  }
  ((ai.pending = { calls: r, card: n }), addMsg("bot prop-wrap", n));
}
function initAssistant(r, auth) {
  let e = window.AI_SETTINGS || {};
  if (!e.recaptchaKey || /PLAK|PASTE/i.test(e.recaptchaKey) || !/^https:\/\//.test(e.workerUrl || "")) return;
  try {
    (e.appCheckDebug && (self.FIREBASE_APPCHECK_DEBUG_TOKEN = !0),
      (ai.appCheck = initializeAppCheck(r, {
        provider: new ReCaptchaEnterpriseProvider(e.recaptchaKey),
        isTokenAutoRefreshEnabled: !0,
      })),
      (ai.auth = auth),
      (ai.url = e.workerUrl));
  } catch (i) {
    console.error("assistant disabled", i);
    return;
  }
  let t = $("aiFab"),
    n = $("aiPanel");
  t.hidden = !1;
  let h = $("aiHello"),
    met = !!store.get("reisplan.tiago.met");
  met
    ? myName && h.replaceChildren(renderMarkdown("Olá " + myName + "! Waar kan ik je mee helpen?"))
    : h.replaceChildren(
        renderMarkdown(
          "Olá" +
            (myName ? " " + myName : "") +
            "! Ik ben **Tiago**, geboren en getogen in Alfama, de oudste bairro (wijk) van Lissabon. Ik ken jullie hele reisplan, van de pastéis de nata in Belém tot het fogo de artifício (vuurwerk) op oudejaarsavond.\n\nVraag me gerust van alles: wat we amanhã (morgen) doen, hoe je ergens komt, of wat leuk is als het regent. Ik kan ook dingen in het plan of op de checklist zetten, maar pas als jij OK zegt. Com certeza!\n\nVamos lá?",
        ),
      );
  let s = (i) => {
    ((n.hidden = !i), (t.hidden = i), i && (met || ((met = !0), store.set("reisplan.tiago.met", "1")), setTimeout(() => $("aiInput").focus(), 50)));
  };
  (t.addEventListener("click", () => s(!0)),
    $("aiClose").addEventListener("click", () => s(!1)),
    $("aiForm").addEventListener("submit", (i) => {
      i.preventDefault();
      let o = $("aiInput").value;
      (($("aiInput").value = ""), ask(o));
    }),
    $("aiSuggest")
      .querySelectorAll("button")
      .forEach((i) => i.addEventListener("click", () => ask(i.textContent))));
}
var config = window.FIREBASE_CONFIG;
if (!config || !config.apiKey || /PLAK|PASTE/i.test(config.apiKey))
  showBanner("Firebase is nog niet ingesteld. Vul je projectgegevens in config.js in (zie README).");
else {
  let r = initializeApp(config);
  try {
    db = initializeFirestore(r, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    db = getFirestore(r);
  }
  let e = getAuth(r);
  (initAssistant(r, e),
    config.emulatorHost &&
      (connectFirestoreEmulator(db, config.emulatorHost, 8080),
      connectAuthEmulator(e, "http://" + config.emulatorHost + ":9099", { disableWarnings: !0 })));
  let t = !1;
  onAuthStateChanged(e, async (n) => {
    if (!n) {
      signInAnonymously(e).catch((s) => {
        (console.error(s),
          showBanner(
            navigator.onLine
              ? "Inloggen bij het plan lukte niet. Staat anonieme login aan in Firebase?"
              : "Je bent offline. Open het plan \xE9\xE9n keer met internet om te beginnen.",
          ));
      });
      return;
    }
    if (((uid = n.uid), !t)) {
      ((t = !0), setDisabled(!1), renderWho(), myName || askName());
      try {
        await seedOnce();
      } catch (s) {
        (console.error(s),
          showBanner(
            "Het oude plan importeren lukte niet (" +
              (s && (s.code || s.message)) +
              "). Herlaad de pagina om het opnieuw te proberen.",
          ));
      }
      listen();
    }
  });
}
