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
  const paidPairs = new Set(); // pairs that have had a payback
  const pairKey = (a, b) => [a, b].sort().join("|");
  const known = (d) => ids.includes(d.from) && ids.includes(d.to) && d.from !== d.to;
  // Go through everything in the order it was added
  const oldestFirst = [...entries].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  for (const e of oldestFirst) {
    const isPayment = e.type === "payment";
    for (const d of (isPayment ? [e] : expenseDebts(e)).filter(known)) {
      const { from, to, amount } = d;
      if (isPayment) {
        // Reduce what "from" owes. Anything extra is now owed back to them.
        const used = Math.min(amount, owed[from][to]);
        owed[from][to] -= used;
        owed[to][from] += amount - used;
        paidPairs.add(pairKey(from, to));
      } else {
        owed[from][to] += amount;
      }
      // After a payback, if both sides cancel out, the pair is settled: show 0.
      if (paidPairs.has(pairKey(from, to)) && owed[from][to] === owed[to][from]) {
        owed[from][to] = owed[to][from] = 0;
      }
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
