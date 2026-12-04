'use strict';
(() => {
  const REF = 'ponte';
  const PROJECTS = [
    {
      id: 'foco',
      name: 'Foco',
      url: 'https://lucasol1337.github.io/foco/?ref=ponte',
      description: {
        en: 'Terminal music player with adaptive taste weights and sprint timer.',
        pt: 'Player de música no terminal com pesos de gosto e cronômetro de sprints.',
      },
    },
    {
      id: 'ramdog',
      name: 'RamDog',
      url: 'https://lucasol1337.github.io/RamDog/?ref=ponte',
      description: {
        en: 'Watch RAM usage and spot heavy processes quickly.',
        pt: 'Monitore o uso de RAM e identifique processos pesados rapidamente.',
      },
    },
    {
      id: 'sussurro',
      name: 'Sussurro',
      url: 'https://lucasol1337.github.io/sussurro/?ref=ponte',
      description: {
        en: 'Local voice dictation for Linux desktops.',
        pt: 'Ditado por voz local para desktops Linux.',
      },
    },
    {
      id: 'lucas-ol',
      name: 'lucas-ol.com',
      url: 'https://lucas-ol.com/?ref=ponte',
      description: {
        en: 'Portfolio, technical notes and experiments by Lucas OL.',
        pt: 'Portfólio, notas técnicas e experimentos de Lucas OL.',
      },
    },
    {
      id: 'benchmark',
      name: 'Benchmark 3D',
      url: 'https://benchmark.symbiose.si/?ref=ponte',
      description: {
        en: 'Interactive 3D benchmarks and visual experiments.',
        pt: 'Benchmarks 3D interativos e experimentos visuais.',
      },
    },
    {
      id: 'arrow',
      name: 'The Last Arrow',
      url: 'https://arrow.symbiose.si/?ref=ponte',
      description: {
        en: 'Browser-based archery survival game.',
        pt: 'Jogo de sobrevivência com arco no navegador.',
      },
    },
  ];

  function isSafeHttpsUrl(raw) {
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 512 || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return false;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' && !!parsed.hostname && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  }

  function projectsFor(lang, serverProjects) {
    const code = lang === 'pt' ? 'pt' : 'en';
    if (Array.isArray(serverProjects) && serverProjects.length) {
      return serverProjects
        .filter(item => item && typeof item.name === 'string' && isSafeHttpsUrl(item.url))
        .map(item => ({
          id: String(item.id || item.name),
          name: item.name,
          url: item.url,
          description: typeof item.description === 'string' ? item.description : '',
        }));
    }
    return PROJECTS.map(item => ({
      id: item.id,
      name: item.name,
      url: item.url,
      description: item.description[code] || item.description.en,
    }));
  }

  function escapeAttr(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function render(listEl, supportEl, options) {
    const opts = options || {};
    const lang = opts.lang === 'pt' ? 'pt' : 'en';
    const items = projectsFor(lang, opts.projects);
    if (listEl) {
      listEl.innerHTML = items.map(item =>
        `<a class="vitrine-item" href="${escapeAttr(item.url)}" target="_blank" rel="noopener noreferrer" data-vitrine-target="${escapeAttr(item.id)}">` +
        `<span><strong>${escapeAttr(item.name)}</strong>${item.description ? `<small>${escapeAttr(item.description)}</small>` : ''}</span>` +
        `<span aria-hidden="true">↗</span></a>`
      ).join('');
    }
    if (supportEl) {
      const url = isSafeHttpsUrl(opts.supportUrl) ? opts.supportUrl.trim() : '';
      if (url) {
        supportEl.setAttribute('href', url);
        supportEl.hidden = false;
      } else {
        supportEl.removeAttribute('href');
        supportEl.hidden = true;
      }
    }
  }

  window.PonteVitrine = {
    REF,
    PROJECTS,
    isSafeHttpsUrl,
    projectsFor,
    render,
  };
})();
