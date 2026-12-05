// Temas e cor de destaque. Carregado no <head> para aplicar antes de desenhar a tela.
(function () {
  const KEY = 'habitos-rotinas:theme';

  const THEMES = {
    escuro:   { label: 'Escuro',    dark: true,  bg: '#14161c', surface: '#1e212a', surface2: '#272b36', text: '#eef0f5', muted: '#9aa1b2' },
    amoled:   { label: 'Preto',     dark: true,  bg: '#000000', surface: '#101014', surface2: '#1c1c22', text: '#f2f2f5', muted: '#8e8e99' },
    oceano:   { label: 'Oceano',    dark: true,  bg: '#0b1a2a', surface: '#112538', surface2: '#1a3550', text: '#e6f1fb', muted: '#8fb0cc' },
    floresta: { label: 'Floresta',  dark: true,  bg: '#0f1a14', surface: '#16261d', surface2: '#21382a', text: '#e8f3ec', muted: '#9db8a7' },
    vinho:    { label: 'Vinho',     dark: true,  bg: '#1c1016', surface: '#2a1820', surface2: '#3a222d', text: '#f7e9ef', muted: '#c09aab' },
    claro:    { label: 'Claro',     dark: false, bg: '#f3f4f8', surface: '#ffffff', surface2: '#e6e8ef', text: '#1b1d24', muted: '#5f6676' },
    areia:    { label: 'Areia',     dark: false, bg: '#f6f1e7', surface: '#fffcf5', surface2: '#ebe3d2', text: '#2a241a', muted: '#6f6553' },
    lavanda:  { label: 'Lavanda',   dark: false, bg: '#f3f0fb', surface: '#ffffff', surface2: '#e5def5', text: '#221c33', muted: '#6b6385' },
  };

  const ACCENTS = {
    azul:    { label: 'Azul',    dark: '#6c8cff', light: '#3d63e6' },
    roxo:    { label: 'Roxo',    dark: '#a47bff', light: '#7a4ee0' },
    verde:   { label: 'Verde',   dark: '#34c77b', light: '#16924f' },
    laranja: { label: 'Laranja', dark: '#ff8f4a', light: '#d9621a' },
    rosa:    { label: 'Rosa',    dark: '#ff6fa8', light: '#d63a7a' },
    ciano:   { label: 'Ciano',   dark: '#2ec4d6', light: '#0f8a9a' },
  };

  // Cores das classificações: versões mais fortes nos temas claros, para manter contraste.
  const KIND_COLORS = {
    dark:  { vicio: '#ff6b6b', habito_ruim: '#ffb74d', habito: '#4cd18a', rotina: '#6c8cff', danger: '#ff6b6b', ok: '#4cd18a', warn: '#ffb74d', 'on-kind': '#111111' },
    light: { vicio: '#d63c3c', habito_ruim: '#c97800', habito: '#16924f', rotina: '#3d63e6', danger: '#d63c3c', ok: '#16924f', warn: '#c97800', 'on-kind': '#ffffff' },
  };

  function read() {
    try { return { theme: 'escuro', accent: 'azul', ...JSON.parse(localStorage.getItem(KEY)) }; }
    catch { return { theme: 'escuro', accent: 'azul' }; }
  }

  function resolve(name) {
    if (name === 'auto') return matchMedia('(prefers-color-scheme: light)').matches ? 'claro' : 'escuro';
    return THEMES[name] ? name : 'escuro';
  }

  function apply(pref = read()) {
    const t = THEMES[resolve(pref.theme)];
    const a = ACCENTS[pref.accent] || ACCENTS.azul;
    const k = KIND_COLORS[t.dark ? 'dark' : 'light'];
    const s = document.documentElement.style;
    s.setProperty('--bg', t.bg);
    s.setProperty('--surface', t.surface);
    s.setProperty('--surface-2', t.surface2);
    s.setProperty('--text', t.text);
    s.setProperty('--muted', t.muted);
    s.setProperty('--primary', t.dark ? a.dark : a.light);
    for (const [name, color] of Object.entries(k)) s.setProperty('--' + name, color);
    document.documentElement.style.colorScheme = t.dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = t.bg;
  }

  function set(change) {
    const pref = { ...read(), ...change };
    localStorage.setItem(KEY, JSON.stringify(pref));
    apply(pref);
    return pref;
  }

  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (read().theme === 'auto') apply(); });
  apply();

  window.Theme = { THEMES, ACCENTS, read, set, apply, resolve };
})();
