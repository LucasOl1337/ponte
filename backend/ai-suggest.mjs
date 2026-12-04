import path from 'node:path';
import { ApiError } from './process.mjs';
import { message } from './i18n.mjs';

export const DEFAULT_AI_URL = 'https://ia.symbiose.si/v1/ponte/suggest-command';
export const VALID_RISK_LEVELS = new Set(['low', 'medium', 'high']);
export const MAX_INTENT_LENGTH = 500;
const MAX_COMMAND_LENGTH = 2000;
const MAX_EXPLANATION_LENGTH = 2000;
const DEFAULT_TIMEOUT_MS = 20000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function resolveAiUrl(env = process.env) {
  const raw = typeof env?.PONTE_AI_URL === 'string' ? env.PONTE_AI_URL.trim() : '';
  const candidate = raw || DEFAULT_AI_URL;
  if (candidate.length > 512 || /[\u0000-\u001f\u007f\s]/.test(candidate)) {
    throw new Error('PONTE_AI_URL must be a valid HTTPS URL (or HTTP loopback for testing).');
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('PONTE_AI_URL must be a valid HTTPS URL (or HTTP loopback for testing).');
  }
  const isHttps = parsed.protocol === 'https:';
  const isLoopbackHttp = parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  if ((!isHttps && !isLoopbackHttp) || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('PONTE_AI_URL must use HTTPS (or HTTP loopback for testing) without credentials.');
  }
  return parsed.toString();
}

export function detectOs(platform = process.platform) {
  if (platform === 'linux') return 'linux';
  if (platform === 'darwin') return 'macos';
  if (platform === 'win32') return 'windows';
  return 'linux';
}

export function detectShell(env = process.env) {
  const raw = typeof env?.SHELL === 'string' ? env.SHELL.trim() : '';
  const base = raw ? path.basename(raw).toLowerCase() : '';
  if (/^[a-z0-9._-]{1,24}$/.test(base)) return base;
  return 'bash';
}

export function normalizeLang(value) {
  return typeof value === 'string' && /^pt(?:-|$)/i.test(value.trim()) ? 'pt' : 'en';
}

export function validateIntent(value) {
  if (typeof value !== 'string') throw new ApiError(400, 'AI_INVALID_INTENT');
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_INTENT_LENGTH || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(trimmed)) {
    throw new ApiError(400, 'AI_INVALID_INTENT');
  }
  return trimmed;
}

function normalizeToken(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  return /^[a-z0-9._-]{1,32}$/.test(trimmed) ? trimmed : fallback;
}

/**
 * Strictly validates the Gateway response JSON and ALWAYS enforces
 * requires_confirmation: true (Q14 safety invariant: never auto-execute).
 */
export function validateGatewayResponse(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const command = typeof payload.command === 'string' ? payload.command.trim() : '';
  const explanation = typeof payload.explanation === 'string' ? payload.explanation.trim() : '';
  const risk = typeof payload.risk_level === 'string' ? payload.risk_level.trim().toLowerCase() : '';
  if (!command || command.length > MAX_COMMAND_LENGTH) return null;
  // Reject NUL, ESC, and C0 control chars (except \n/\t) in suggested commands.
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(command)) return null;
  if (!explanation || explanation.length > MAX_EXPLANATION_LENGTH) return null;
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(explanation)) return null;
  if (!VALID_RISK_LEVELS.has(risk)) return null;
  return {
    command,
    explanation,
    risk_level: risk,
    // Q14 invariant: forced to true client-side regardless of upstream payload.
    requires_confirmation: true,
  };
}

function fallbackResponse({ status, reason, errorCode, lang }) {
  return {
    ok: false,
    status,
    fallback: true,
    reason,
    errorCode,
    error: message(errorCode, lang),
    command: null,
    explanation: null,
    risk_level: null,
    requires_confirmation: true,
  };
}

export function createAiSuggester({ env = process.env, version = 'dev', fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  let configuredUrl = null;
  try {
    configuredUrl = resolveAiUrl(env);
  } catch {
    configuredUrl = null;
  }

  return {
    url: configuredUrl,
    /**
     * Requests a command suggestion from the Ponte AI Gateway.
     * Never executes any command; always enforces requires_confirmation: true;
     * degrades cleanly on HTTP 429 or network/upstream failures.
     */
    async suggest({ intent, lang, os, shell } = {}) {
      const cleanIntent = validateIntent(intent);
      const cleanLang = normalizeLang(lang);
      const cleanOs = normalizeToken(os, detectOs());
      const cleanShell = normalizeToken(shell, detectShell(env));

      if (!configuredUrl || typeof fetchImpl !== 'function') {
        return fallbackResponse({ status: 503, reason: 'unavailable', errorCode: 'AI_UNAVAILABLE', lang: cleanLang });
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        response = await fetchImpl(configuredUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-App-Version': String(version || 'dev'),
            'X-App-Lang': cleanLang,
          },
          body: JSON.stringify({
            lang: cleanLang,
            os: cleanOs,
            shell: cleanShell,
            intent: cleanIntent,
          }),
          redirect: 'error',
          signal: controller.signal,
        });
      } catch {
        return fallbackResponse({ status: 503, reason: 'unavailable', errorCode: 'AI_UNAVAILABLE', lang: cleanLang });
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 429) {
        return fallbackResponse({ status: 429, reason: 'quota_exceeded', errorCode: 'AI_QUOTA_EXCEEDED', lang: cleanLang });
      }
      if (!response.ok) {
        return fallbackResponse({ status: 503, reason: 'unavailable', errorCode: 'AI_UNAVAILABLE', lang: cleanLang });
      }

      let body;
      try {
        body = await response.json();
      } catch {
        return fallbackResponse({ status: 503, reason: 'invalid_response', errorCode: 'AI_UNAVAILABLE', lang: cleanLang });
      }

      const validated = validateGatewayResponse(body);
      if (!validated) {
        return fallbackResponse({ status: 503, reason: 'invalid_response', errorCode: 'AI_UNAVAILABLE', lang: cleanLang });
      }

      return {
        ok: true,
        ...validated,
        requires_confirmation: true,
      };
    },
  };
}
