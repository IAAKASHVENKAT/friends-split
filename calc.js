// All money is stored as whole paise (₹10.50 = 1050) so totals never drift
// into things like 759.7500001.

export const toPaise = (rupees) => Math.round(Number(rupees) * 100);

/** Who owes whom because of ONE expense: [{ from, to, amount }] */
export function expenseDebts(e) {
  if (e.split === "custom") {
    return (e.custom || []).filter((r) => r.from !== r.to && r.amount > 0);
  }
  let sharers = [...new Set(e.people || [])].filter((id) => id !== e.paidBy);
  // "include": payer is one of the people dividing the bill.
  // Payer goes first, so any leftover paisa lands on the payer.
  if (e.split === "include") sharers = [e.paidBy, ...sharers];
  if (!sharers.length) return [];

  const base = Math.floor(e.amount / sharers.length);
  const extra = e.amount - base * sharers.length;
  return sharers
    .map((id, i) => ({ from: id, to: e.paidBy, amount: base + (i < extra ? 1 : 0) }))
    .filter((d) => d.from !== d.to && d.amount > 0);
}

const grid = (ids) =>
  Object.fromEntries(ids.map((r) => [r, Object.fromEntries(ids.map((c) => [c, 0]))]));

/**
 * owed[row][col] = what the row person STILL owes the column person, after paybacks.
 * The Matrix and Settle up pages both come from this, so they always agree.
 */
export function buildMatrices(entries, ids) {
  const owed = grid(ids);
  const paidPairs = new Set(); // pairs that have had a payback or a shortcut
  const pairKey = (a, b) => [a, b].sort().join("|");
  const known = (d) => ids.includes(d.from) && ids.includes(d.to) && d.from !== d.to;
  // Go through everything in the order it was added
  const oldestFirst = [...entries].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  // After a payback, if both sides cancel out, the pair is settled: show 0.
  const tidy = (a, b) => {
    if (paidPairs.has(pairKey(a, b)) && owed[a][b] === owed[b][a]) owed[a][b] = owed[b][a] = 0;
  };
  const addDebt = ({ from, to, amount }) => {
    if (!known({ from, to })) return;
    owed[from][to] += amount;
    tidy(from, to);
  };
  const addPayment = ({ from, to, amount }) => {
    if (!known({ from, to })) return;
    // Reduce what "from" owes. Anything extra is now owed back to them.
    const used = Math.min(amount, owed[from][to]);
    owed[from][to] -= used;
    owed[to][from] += amount - used;
    paidPairs.add(pairKey(from, to));
    tidy(from, to);
  };

  for (const e of oldestFirst) {
    if (e.type !== "payment") {
      expenseDebts(e).forEach(addDebt);
    } else if (e.via) {
      // Shortcut: "from" stops owing "via", "via" stops owing "to",
      // and "from" owes "to" instead.
      const { from, via, to, amount } = e;
      addPayment({ from, to: via, amount });
      addPayment({ from: via, to, amount });
      if (from !== to) paidPairs.add(pairKey(from, to));
      addDebt({ from, to, amount });
    } else {
      addPayment(e);
    }
  }
  return { owed };
}

/** Settle up: one line per pair that still has money pending. */
export function settlements(entries, ids) {
  const { owed } = buildMatrices(entries, ids);
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      let from = ids[i];
      let to = ids[j];
      if (owed[from][to] === owed[to][from]) continue;
      if (owed[from][to] < owed[to][from]) [from, to] = [to, from];
      out.push({
        from, to,
        amount: owed[from][to] - owed[to][from],
        owes: owed[from][to],
        owedBack: owed[to][from],
      });
    }
  }
  return out.sort((a, b) => ids.indexOf(a.to) - ids.indexOf(b.to));
}

/** Chains like A → B → C, where A could pay C directly. Biggest first. */
export function suggestShortcuts(entries, ids) {
  const pending = settlements(entries, ids);
  return pending
    .flatMap((first) => pending
      .filter((second) => second.from === first.to && second.to !== first.from)
      .map((second) => ({
        from: first.from, via: first.to, to: second.to,
        amount: Math.min(first.amount, second.amount),
      })))
    .sort((a, b) => b.amount - a.amount);
}

/** Totals for one category: what each person paid, and what it really cost them. */
export function categorySummary(entries, ids) {
  const paid = Object.fromEntries(ids.map((id) => [id, 0]));
  const cost = { ...paid };
  let total = 0;
  for (const e of entries.filter((x) => x.type !== "payment")) {
    total += e.amount;
    paid[e.paidBy] += e.amount;
    cost[e.paidBy] += e.amount;
    for (const d of expenseDebts(e)) {
      cost[d.from] += d.amount;
      cost[d.to] -= d.amount;
    }
  }
  const count = ids.filter((id) => cost[id] > 0).length;
  return {
    total, count,
    average: count ? Math.round(total / count) : 0,
    people: ids.map((id) => ({ id, paid: paid[id], cost: cost[id] })),
  };
}
