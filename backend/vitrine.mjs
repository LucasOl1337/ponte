export const VITRINE_REF = 'ponte';

const RAW_PROJECTS = [
  {
    id: 'foco',
    name: 'Foco',
    baseUrl: 'https://lucasol1337.github.io/foco/',
    description: {
      en: 'Terminal music player with adaptive taste weights and sprint timer.',
      pt: 'Player de música no terminal com pesos de gosto e cronômetro de sprints.',
    },
  },
  {
    id: 'ramdog',
    name: 'RamDog',
    baseUrl: 'https://lucasol1337.github.io/RamDog/',
    description: {
      en: 'Watch RAM usage and spot heavy processes quickly.',
      pt: 'Monitore o uso de RAM e identifique processos pesados rapidamente.',
    },
  },
  {
    id: 'sussurro',
    name: 'Sussurro',
    baseUrl: 'https://lucasol1337.github.io/sussurro/',
    description: {
      en: 'Local voice dictation for Linux desktops.',
      pt: 'Ditado por voz local para desktops Linux.',
    },
  },
  {
    id: 'lucas-ol',
    name: 'lucas-ol.com',
    baseUrl: 'https://lucas-ol.com/',
    description: {
      en: 'Portfolio, technical notes and experiments by Lucas OL.',
      pt: 'Portfólio, notas técnicas e experimentos de Lucas OL.',
    },
  },
  {
    id: 'benchmark',
    name: 'Benchmark 3D',
    baseUrl: 'https://benchmark.symbiose.si/',
    description: {
      en: 'Interactive 3D benchmarks and visual experiments.',
      pt: 'Benchmarks 3D interativos e experimentos visuais.',
    },
  },
  {
    id: 'arrow',
    name: 'The Last Arrow',
    baseUrl: 'https://arrow.symbiose.si/',
    description: {
      en: 'Browser-based archery survival game.',
      pt: 'Jogo de sobrevivência com arco no navegador.',
    },
  },
];

export function withVitrineRef(rawUrl, ref = VITRINE_REF) {
  const parsed = new URL(rawUrl);
  if (!parsed.searchParams.has('ref')) parsed.searchParams.set('ref', ref);
  return parsed.toString();
}

export const VITRINE_PROJECTS = Object.freeze(
  RAW_PROJECTS.map(item => Object.freeze({
    id: item.id,
    name: item.name,
    url: withVitrineRef(item.baseUrl, VITRINE_REF),
    description: Object.freeze({ ...item.description }),
  })),
);

export const DEFAULT_SUPPORT_URL = 'https://ia.symbiose.si/support';

/**
 * Resolves the voluntary support URL (defaults to ia.symbiose.si/support?ref=ponte).
 * Can be overridden with a valid https:// URL via PONTE_SUPPORT_URL or hidden with "" / "off".
 */
export function resolveSupportUrl(env = process.env) {
  const hasOverride = env != null && Object.prototype.hasOwnProperty.call(env, 'PONTE_SUPPORT_URL') && env.PONTE_SUPPORT_URL !== undefined;
  const raw = hasOverride
    ? (typeof env.PONTE_SUPPORT_URL === 'string' ? env.PONTE_SUPPORT_URL.trim() : '')
    : DEFAULT_SUPPORT_URL;
  if (!raw || /^(off|none|0)$/i.test(raw) || raw.length > 512 || /[\u0000-\u001f\u007f\s]/.test(raw)) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) return null;
  if (!parsed.searchParams.has('ref')) parsed.searchParams.set('ref', VITRINE_REF);
  return parsed.toString();
}

export function getVitrine({ env = process.env, locale = 'en' } = {}) {
  const lang = locale === 'pt' ? 'pt' : 'en';
  return {
    ref: VITRINE_REF,
    projects: VITRINE_PROJECTS.map(item => ({
      id: item.id,
      name: item.name,
      url: item.url,
      description: item.description[lang],
    })),
    supportUrl: resolveSupportUrl(env),
  };
}
