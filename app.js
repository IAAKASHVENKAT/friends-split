import { PEOPLE, DEFAULT_SHARERS } from "./config.js";
import { toPaise, expenseDebts, buildMatrices, settlements } from "./calc.js";
import { createStore, isConfigured } from "./store.js";

const $ = (id) => document.getElementById(id);
const IDS = PEOPLE.map((p) => p.id);
const nameOf = (id) => PEOPLE.find((p) => p.id === id)?.name ?? id;
const SPLIT_LABEL = { include: "Payer included", exclude: "Payer excluded", custom: "Custom" };
const PAGES = ["add", "history", "matrix", "settle"];

let store;
let entries = [];
let loaded = false;
let editingId = null;       // expense being edited
let editingPayId = null;    // payment being edited
const sharers = new Set(DEFAULT_SHARERS);

const money = (paise) =>
  "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const today = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

// Builds elements with textContent, so nothing typed by a user runs as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const button = (text, onclick, className = "ghost small") =>
  el("button", { type: "button", textContent: text, className, onclick });

function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("toast").hidden = true), 3500);
}
function banner(text, bad = false) {
  $("banner").textContent = text;
  $("banner").className = bad ? "banner bad" : "banner";
  $("banner").hidden = false;
}
// Don't wait for the server: Firestore shows the change locally straight away.
function save(promise, okText) {
  toast(okText);
  promise.catch((err) => {
    console.error(err);
    toast("Could not save: " + (err.code || err.message));
  });
}

/* ---------- Add / edit expense ---------- */
const peopleOptions = (select, value) => {
  select.replaceChildren(...PEOPLE.map((p) => new Option(p.name, p.id)));
  if (value) select.value = value;
};
const splitMode = () => document.querySelector("input[name=split]:checked").value;

function renderWho() {
  const mode = splitMode();
  const payer = $("f-paidby").value;
  $("who-box").hidden = mode === "custom";
  $("custom-box").hidden = mode !== "custom";
  $("who").replaceChildren(
    ...PEOPLE.map((p) => {
      const isPayer = p.id === payer;
      const box = el("input", {
        type: "checkbox",
        value: p.id,
        checked: isPayer ? mode === "include" : sharers.has(p.id),
        disabled: isPayer,
        onchange: () => {
          box.checked ? sharers.add(p.id) : sharers.delete(p.id);
          renderPreview();
        },
      });
      return el("label", {}, box, el("span", { textContent: p.name + (isPayer ? " (paid)" : "") }));
    })
  );
}

function addRow(row = {}) {
  const payer = $("f-paidby").value;
  const from = el("select", { className: "r-from" });
  const to = el("select", { className: "r-to" });
  peopleOptions(from, row.from || IDS.find((id) => id !== payer));
  peopleOptions(to, row.to || payer);
  const amount = el("input", {
    className: "r-amount", type: "number", inputMode: "decimal", min: "0.01", step: "0.01",
    value: row.amount ? row.amount / 100 : "",
  });
  const node = el("div", { className: "row" });
  node.append(
    el("label", {}, "Who pays", from),
    el("label", {}, "To whom", to),
    el("label", {}, "₹", amount),
    button("✕", () => { node.remove(); renderPreview(); }, "ghost danger")
  );
  node.lastChild.ariaLabel = "Remove row";
  $("custom-rows").append(node);
}

function readForm() {
  const split = splitMode();
  const paidBy = $("f-paidby").value;
  const custom = split !== "custom" ? [] :
    [...$("custom-rows").children].map((r) => ({
      from: r.querySelector(".r-from").value,
      to: r.querySelector(".r-to").value,
      amount: toPaise(r.querySelector(".r-amount").value),
    }));
  let people = [];
  if (split !== "custom") {
    people = IDS.filter((id) => (id === paidBy ? split === "include" : sharers.has(id)));
  }
  return {
    type: "expense",
    title: $("f-title").value.trim(),
    date: $("f-date").value,
    amount: toPaise($("f-amount").value),
    paidBy, split, people, custom,
  };
}

function problemWith(e) {
  if (!(e.amount > 0)) return "Enter the amount.";
  if (e.split === "custom") {
    if (!e.custom.length) return "Add at least one row.";
    if (e.custom.some((r) => !(r.amount > 0))) return "Every row needs an amount.";
    if (e.custom.some((r) => r.from === r.to)) return "A person can't pay themselves.";
    const total = e.custom.reduce((sum, r) => sum + r.amount, 0);
    if (total > e.amount) return `Rows add up to ${money(total)}, more than the amount ${money(e.amount)}.`;
  } else if (!e.people.some((id) => id !== e.paidBy)) {
    return "Tick at least one person other than the payer.";
  }
  return "";
}

function renderPreview() {
  const e = readForm();
  const box = $("preview");
  const problem = $("f-amount").value ? problemWith(e) : "";
  box.className = problem ? "preview error" : "preview";
  if (problem) return void (box.textContent = problem);
  if (!$("f-amount").value) return void box.replaceChildren();
  box.replaceChildren(
    ...expenseDebts(e).map((d) =>
      el("div", { textContent: `${nameOf(d.from)} owes ${nameOf(d.to)} ${money(d.amount)}` }))
  );
}

function resetForm() {
  const payer = $("f-paidby").value;
  editingId = null;
  $("expense-form").reset();
  $("f-paidby").value = payer;
  $("f-date").value = today();
  sharers.clear();
  DEFAULT_SHARERS.forEach((id) => sharers.add(id));
  $("custom-rows").replaceChildren();
  addRow();
  $("form-title").textContent = "Add a transaction";
  $("save").textContent = "Save";
  $("cancel-edit").hidden = true;
  renderWho();
  renderPreview();
}

function editExpense(e) {
  resetForm();
  editingId = e.id;
  $("f-title").value = e.title;
  $("f-date").value = e.date;
  $("f-amount").value = e.amount / 100;
  $("f-paidby").value = e.paidBy;
  document.querySelector(`input[name=split][value=${e.split}]`).checked = true;
  if (e.split === "custom") {
    $("custom-rows").replaceChildren();
    e.custom.forEach(addRow);
  } else {
    sharers.clear();
    e.people.forEach((id) => sharers.add(id));
  }
  $("form-title").textContent = "Edit transaction";
  $("save").textContent = "Save changes";
  $("cancel-edit").hidden = false;
  renderWho();
  renderPreview();
  location.hash = "add";
}

/* ---------- Payments (paying back) ---------- */
function openPayment({ from = IDS[1], to = IDS[0], amount, date, title, id } = {}) {
  editingPayId = id || null;
  peopleOptions($("p-from"), from);
  peopleOptions($("p-to"), to);
  $("p-amount").value = amount ? amount / 100 : "";
  $("p-date").value = date || today();
  $("p-note").value = title || "";
  $("pay-title").textContent = id ? "Edit payment" : "Record a payment";
  $("pay-error").hidden = true;
  $("pay-dialog").showModal();
}

function submitPayment(event) {
  event.preventDefault();
  const data = {
    type: "payment",
    from: $("p-from").value,
    to: $("p-to").value,
    amount: toPaise($("p-amount").value),
    date: $("p-date").value,
    title: $("p-note").value.trim(),
    updatedAt: Date.now(),
  };
  if (data.from === data.to) {
    $("pay-error").textContent = "Choose two different people.";
    $("pay-error").hidden = false;
    return;
  }
  // Warn if this pays more than what is pending.
  const others = entries.filter((e) => e.id !== editingPayId);
  const due = settlements(others, IDS).find((s) => s.from === data.from && s.to === data.to)?.amount || 0;
  if (data.amount > due &&
      !confirm(`${nameOf(data.from)} currently owes ${nameOf(data.to)} ${money(due)}. ` +
               `Save ${money(data.amount)} anyway? The extra will be owed back.`)) return;

  save(editingPayId ? store.update(editingPayId, data)
                    : store.add({ ...data, createdAt: Date.now() }), "Payment saved");
  $("pay-dialog").close();
}

/* ---------- Pages ---------- */
const sorted = () =>
  [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

const emptyItem = (text) => el("li", { className: "empty", textContent: loaded ? text : "Loading…" });

/* ----- Filters (used by History and Settle up) ----- */
function setupFilter(prefix, render) {
  const person = $(prefix + "-person");
  const view = $(prefix + "-view");
  person.replaceChildren(new Option("Everyone", ""), ...PEOPLE.map((p) => new Option(p.name, p.id)));
  const refreshViews = () => {
    const name = person.value ? nameOf(person.value) : "";
    const chosen = view.value;
    view.replaceChildren(
      new Option(name ? `All of ${name}'s` : "All", "all"),
      ...(name ? [new Option(`Should be paid to ${name}`, "receive"),
                  new Option(`${name} has to pay`, "pay")] : []));
    view.value = name && chosen ? chosen : "all";
    view.disabled = !name;
  };
  refreshViews();
  person.onchange = () => { refreshViews(); render(); };
  view.onchange = render;
}
const filterOf = (prefix) => ({ who: $(prefix + "-person").value, view: $(prefix + "-view").value });

// Does a "from owes to" line match the filter?
const debtMatches = (d, { who, view }) =>
  !who ||
  (view === "receive" ? d.to === who :
   view === "pay" ? d.from === who :
   d.from === who || d.to === who);

const involves = (e, who) =>
  (e.type === "payment"
    ? [e.from, e.to]
    : [e.paidBy, ...(e.people || []), ...expenseDebts(e).flatMap((d) => [d.from, d.to])]
  ).includes(who);

/* ----- History ----- */
function renderHistory() {
  const filter = filterOf("h");
  const { who, view } = filter;
  const oneSide = view !== "all"; // "should be paid to" or "has to pay"
  let total = 0;
  const items = [];

  for (const e of sorted()) {
    const isPay = e.type === "payment";
    let debts = isPay ? [] : expenseDebts(e);
    if (oneSide) {
      debts = debts.filter((d) => debtMatches(d, filter));
      if (!debts.length) continue;
    } else if (who && !involves(e, who)) continue;

    const share = debts.reduce((sum, d) => sum + d.amount, 0);
    total += share;
    const heading = isPay ? `${nameOf(e.from)} paid ${nameOf(e.to)}` : e.title;
    const detail = isPay
      ? [e.date, e.title].filter(Boolean).join(" · ")
      : `${e.date} · ${nameOf(e.paidBy)} paid · ${SPLIT_LABEL[e.split]}` +
        (oneSide ? ` · bill ${money(e.amount)}` : "");
    items.push(el("li", {},
      el("div", {},
        el("b", { textContent: heading }),
        isPay ? el("span", { className: "tag", textContent: "Payback" }) : "",
        el("small", { textContent: detail }),
        el("small", { textContent:
          debts.map((d) => `${nameOf(d.from)} → ${nameOf(d.to)} ${money(d.amount)}`).join(", ") })),
      el("div", { className: "side" },
        el("b", { textContent: money(oneSide ? share : e.amount) }),
        button("Edit", () => (isPay ? openPayment(e) : editExpense(e))),
        button("Delete", () => {
          if (!confirm(`Delete "${heading}" (${money(e.amount)}) for everyone?`)) return;
          if (editingId === e.id) resetForm();
          save(store.remove(e.id), "Deleted");
        }, "ghost small danger"))));
  }

  $("h-total").textContent = !oneSide || !loaded ? "" :
    (view === "receive" ? `Total to be paid to ${nameOf(who)}: ` : `Total ${nameOf(who)} has to pay: `) +
    `${money(total)} (from expenses, before paybacks. See Settle up for what is still pending.)`;
  $("history").replaceChildren(...(items.length ? items : [emptyItem("No matching transactions.")]));
}

/* ----- Matrix ----- */
function renderMatrix() {
  const { owed } = buildMatrices(entries, IDS);
  const head = el("tr", {}, el("th", { textContent: "owes ↓ to →" }),
    ...PEOPLE.map((p) => el("th", { textContent: p.name })));
  const rows = PEOPLE.map((r) => el("tr", {}, el("th", { textContent: r.name }),
    ...PEOPLE.map((c) => {
      const v = owed[r.id][c.id];
      return el("td", {
        textContent: r.id === c.id ? "-" : (v / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }),
        className: v ? "" : "zero",
      });
    })));
  $("matrix").replaceChildren(head, ...rows);
}

/* ----- Settle up ----- */
// For each person: pending amount to get, pending amount to pay, and the difference.
function netBalances(list, who) {
  return PEOPLE.filter((p) => !who || p.id === who).map((p) => {
    const sum = (side) => list.filter((s) => s[side] === p.id).reduce((t, s) => t + s.amount, 0);
    const gets = sum("to");
    const pays = sum("from");
    return { id: p.id, name: p.name, gets, pays, net: gets - pays };
  });
}
const signed = (paise) => (paise > 0 ? "+" : paise < 0 ? "−" : "") + money(Math.abs(paise));

function renderSettle() {
  const filter = filterOf("s");
  const all = settlements(entries, IDS);

  const head = el("tr", {},
    ...["Person", "To get", "To pay", "Net"].map((t) => el("th", { textContent: t })));
  const rows = netBalances(all, filter.who).map((n) => el("tr", {},
    el("th", { textContent: n.name }),
    el("td", { textContent: money(n.gets) }),
    el("td", { textContent: money(n.pays) }),
    el("td", { textContent: signed(n.net), className: n.net > 0 ? "plus" : n.net < 0 ? "minus" : "zero" })));
  $("net").replaceChildren(head, ...rows);

  const items = all.filter((s) => debtMatches(s, filter)).map((s) => {
    const parts = [`owes ${money(s.owes)}`, `minus owed back ${money(s.owedBack)}`];
    if (s.paid) parts.push(`${s.paid > 0 ? "minus" : "plus"} paybacks ${money(Math.abs(s.paid))}`);
    return el("li", {},
      el("div", {},
        el("b", { textContent: `${nameOf(s.from)} → ${nameOf(s.to)}` }),
        el("small", { textContent: parts.join(", ") })),
      el("div", { className: "side" },
        el("b", { textContent: money(s.amount) }),
        button("Mark paid", () => openPayment({ from: s.from, to: s.to, amount: s.amount }), "small")));
  });
  $("settle").replaceChildren(...(items.length ? items : [emptyItem("Nothing pending here.")]));
}

/* ----- CSV downloads ----- */
function downloadCsv(filename, rows) {
  const cell = (value) => {
    let s = String(value ?? "");
    // stop spreadsheet formula tricks, but leave negative numbers as numbers
    if (/^[=+\-@]/.test(s) && isNaN(s)) s = "'" + s;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const blob = new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv" });
  const a = el("a", { href: URL.createObjectURL(blob), download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const rupees = (paise) => (paise / 100).toFixed(2);

// History page button: full backup of every transaction
function exportCsv() {
  const rows = [["date", "type", "what", "amount", "paid by", "split", "who owes whom"]];
  for (const e of sorted()) {
    const pay = e.type === "payment";
    rows.push([e.date, e.type, e.title, rupees(e.amount), nameOf(pay ? e.from : e.paidBy),
      pay ? "" : SPLIT_LABEL[e.split],
      (pay ? [{ from: e.from, to: e.to, amount: e.amount }] : expenseDebts(e))
        .map((d) => `${nameOf(d.from)} ${pay ? "paid" : "owes"} ${nameOf(d.to)} ${rupees(d.amount)}`)
        .join("; ")]);
  }
  downloadCsv(`split-history-${today()}.csv`, rows);
}

// Settle up page button: follows the filters you picked
function exportSettleCsv() {
  if (!loaded) return toast("Still loading, try again in a moment.");
  const filter = filterOf("s");
  const all = settlements(entries, IDS);
  const rows = [
    ["Person", "To get", "To pay", "Net"],
    ...netBalances(all, filter.who).map((n) => [n.name, rupees(n.gets), rupees(n.pays), rupees(n.net)]),
    [],
    ["From", "To", "Pending amount"],
    ...all.filter((s) => debtMatches(s, filter))
      .map((s) => [nameOf(s.from), nameOf(s.to), rupees(s.amount)]),
  ];
  const suffix = filter.who ? `-${nameOf(filter.who)}-${filter.view}` : "";
  downloadCsv(`settle-up${suffix}-${today()}.csv`, rows);
}

setupFilter("h", renderHistory);
setupFilter("s", renderSettle);
$("s-export").onclick = exportSettleCsv;

function showPage() {
  const page = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : "add";
  for (const p of PAGES) $("page-" + p).hidden = p !== page;
  for (const a of $("tabs").children) a.classList.toggle("active", a.hash === "#" + page);
  window.scrollTo(0, 0);
}

/* ---------- Group link ---------- */
const GROUP_PATTERN = /^[A-Za-z0-9]{20,40}$/;
const remember = (id) => { try { localStorage.setItem("split-group", id); } catch {} };
const recall = () => { try { return localStorage.getItem("split-group"); } catch { return null; } };

function goToGroup(id) {
  const url = new URL(location.href);
  url.searchParams.set("g", id);
  location.replace(url);
}
function newGroupId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint32Array(24)), (n) => chars[n % chars.length]).join("");
}

/* ---------- Start ---------- */
async function start() {
  let groupId = new URLSearchParams(location.search).get("g");
  if (isConfigured && !GROUP_PATTERN.test(groupId || "")) {
    if (!groupId && GROUP_PATTERN.test(recall() || "")) return goToGroup(recall());
    $("status").textContent = "";
    $("welcome").hidden = false;
    if (groupId) banner("That link looks incomplete. Ask your friend to send the full link again.", true);
    $("create-group").onclick = () => goToGroup(newGroupId());
    return;
  }

  peopleOptions($("f-paidby"));
  resetForm();
  $("expense-form").addEventListener("input", (event) => {
    if (event.target.type !== "checkbox") renderPreview();
  });
  $("f-paidby").addEventListener("change", (event) => {
    // Point custom rows at the new payer
    for (const row of $("custom-rows").children) {
      row.querySelector(".r-to").value = event.target.value;
    }
    renderWho();
    renderPreview();
  });
  document.querySelectorAll("input[name=split]").forEach((r) =>
    r.addEventListener("change", () => { renderWho(); renderPreview(); }));
  $("add-row").onclick = () => { addRow(); renderPreview(); };
  $("cancel-edit").onclick = () => { resetForm(); location.hash = "history"; };
  $("expense-form").onsubmit = (event) => {
    event.preventDefault();
    const data = { ...readForm(), updatedAt: Date.now() };
    const problem = data.title ? problemWith(data) : "Enter where / what it was.";
    if (problem) return toast(problem);
    const wasEditing = editingId;
    save(wasEditing ? store.update(wasEditing, data)
                    : store.add({ ...data, createdAt: Date.now() }),
         wasEditing ? "Changes saved" : "Transaction added");
    resetForm();
    if (wasEditing) location.hash = "history";
  };
  $("pay-form").onsubmit = submitPayment;
  $("pay-cancel").onclick = () => $("pay-dialog").close();
  $("new-payment").onclick = () => openPayment();
  $("export").onclick = exportCsv;

  $("tabs").hidden = false;
  window.addEventListener("hashchange", showPage);
  showPage();

  try {
    store = await createStore(groupId);
  } catch (err) {
    console.error(err);
    $("save").disabled = true;
    return banner("Could not load Firebase. Check your internet and config.js, then reload.", true);
  }

  if (isConfigured) {
    remember(groupId);
    $("share").hidden = false;
    $("share").onclick = async () => {
      const link = location.origin + location.pathname + "?g=" + groupId;
      try { await navigator.clipboard.writeText(link); toast("Link copied"); }
      catch { prompt("Copy this link:", link); }
    };
  } else {
    $("status").textContent = "Demo";
    banner("Demo mode: entries are saved only in this browser. Add your Firebase keys in config.js to share with friends.");
  }

  store.subscribe(
    (list, meta) => {
      entries = list;
      loaded = true;
      if (isConfigured) {
        $("status").textContent = meta.pending ? "Saving…" : meta.offline ? "Connecting…" : "Synced";
      }
      renderHistory();
      renderMatrix();
      renderSettle();
    },
    (err) => {
      console.error(err);
      $("status").textContent = "Error";
      banner(`Database error (${err.code}). Check that the Firestore rules are published.`, true);
    }
  );
}

start();
