// Texts: every word a game shows goes through a table per language, `i18n/<lang>.toml` in the game
// folder, read flat ("actor.turista.name" for [actor.turista] name = "..."). A text may hold
// {placeholders}; {item:x} and {actor:x} name an item or an actor by its own text; a list of
// strings is a choice of variants, picked by a stable hash of the arguments (so a replay shows the
// same words). A key missing in a language falls back to the game's default language, then to
// the key itself.

export function makeTexts(G, lang) {
  const table = G.texts[lang] || {};
  const base = G.texts[G.language] || {};
  const raw = (key) => (key in table ? table[key] : key in base ? base[key] : undefined);
  function t(key, args = {}, salt = 0) {
    let v = raw(key);
    if (v === undefined) return key;
    if (Array.isArray(v)) {
      const s = `${key}|${JSON.stringify(args)}|${salt}`;
      let h = 2166136261;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      v = v[h % v.length];
    }
    return String(v).replace(/\{(\w+)(?::(\w+))?\}/g, (m, k, sub) => {
      if (k === 'item' && sub) return t(`item.${sub}.name`);
      if (k === 'actor' && sub) return t(`actor.${sub}.name`);
      const x = args[k];
      if (x === undefined) return m;
      if (k === 'item') return t(`item.${x}.name`);
      if (k === 'actor') return t(`actor.${x}.name`);
      if (k === 'price' || k === 'money') return euros(x, lang);
      return String(x);
    });
  }
  t.has = (key) => raw(key) !== undefined;
  t.lang = lang;
  return t;
}

/** Cents as euros, the way the language writes them. */
export function euros(cents, lang = 'it') {
  const v = (Number(cents) / 100).toFixed(2);
  return lang === 'it' ? `€ ${v.replace('.', ',')}` : `€${v}`;
}
