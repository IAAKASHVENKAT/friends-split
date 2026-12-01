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
 * owed[row][col] = total the row person owes the column person from expenses.
 * paid[row][col] = total the row person has already paid back to the column person.
 */
export function buildMatrices(entries, ids) {
  const owed = grid(ids);
  const paid = grid(ids);
  for (const e of entries) {
    if (e.type === "payment") {
      if (paid[e.from] && e.to in paid[e.from]) paid[e.from][e.to] += e.amount;
    } else {
      for (const d of expenseDebts(e)) {
        if (owed[d.from] && d.to in owed[d.from]) owed[d.from][d.to] += d.amount;
      }
    }
  }
  return { owed, paid };
}

/** Final table: one line per pair that still has money pending. */
export function settlements(entries, ids) {
  const { owed, paid } = buildMatrices(entries, ids);
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      let from = ids[i];
      let to = ids[j];
      let net = owed[from][to] - owed[to][from] - paid[from][to] + paid[to][from];
      if (net === 0) continue;
      if (net < 0) [from, to, net] = [to, from, -net];
      out.push({
        from, to, amount: net,
        owes: owed[from][to],
        owedBack: owed[to][from],
        paid: paid[from][to] - paid[to][from],
      });
    }
  }
  return out.sort((a, b) => ids.indexOf(a.to) - ids.indexOf(b.to));
}
