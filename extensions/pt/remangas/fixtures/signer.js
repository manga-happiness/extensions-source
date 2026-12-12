(() => {
  // prettier-ignore
  const z = ["cba", "42tols", "dcba", "hgfe", "321nekot", "654"];
  const r = (s) => s.split('').reverse().join('');
  const j = (a) => a.map(r).join('');
  const s = r(z[1]),
    k = j(z.slice(2, 4)),
    t = j(z.slice(4));

  globalThis.__fixtureSigner = { s, k, t };
})();
