function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}
function declareParams(names) {
  return (req, res, next) => {
    const warnings = [];
    for (const name of Object.keys(req.query || {})) {
      if (names.includes(name)) continue;
      let best, score = 3;
      if (name.length <= 200) for (const candidate of names) {
        const value = distance(name, candidate);
        if (value < score) { best = candidate; score = value; }
      }
      warnings.push('unknown query parameter "' + name + '"' + (best ? ' (did you mean "' + best + '"?)' : ''));
    }
    if (warnings.length) res.setHeader("X-StellarKit-Warning", warnings.join("; ").replace(/[^\x20-\x7e]/g, "").slice(0, 200));
    next();
  };
}
module.exports = { declareParams };
