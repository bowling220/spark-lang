// Shared hardened HTTP fetch helper for Spark v0.3.6 Alpha:
// - Validates every redirect hop BEFORE following (manual redirect loop, max 5 hops)
// - Enforces allowedHosts & http/https protocol on every hop
// - Strips sensitive headers (Authorization, Cookie, Proxy-Authorization, X-Api-Key) on cross-origin redirects
// - Enforces 5 MB response size cap WHILE STREAMING (cancels reader before buffering)

const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'proxy-authorization', 'x-api-key']);
const MAX_REDIRECTS = 5;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function checkHostAllowed(urlObj, allowedHosts) {
  if (!['http:', 'https:'].includes(urlObj.protocol)) {
    throw Object.assign(new Error(`Unsupported URL protocol "${urlObj.protocol}".`), { code: 'BAD_PROTOCOL', status: 0 });
  }
  if (Array.isArray(allowedHosts) && allowedHosts.length && !allowedHosts.includes('*') && !allowedHosts.includes(urlObj.hostname)) {
    throw Object.assign(new Error(`Host "${urlObj.hostname}" is not permitted by network permissions.`), { code: 'HOST_BLOCKED', status: 0 });
  }
}

async function readStreamWithLimit(res, maxBytes, controller) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let totalBytes = 0;
    let text = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          try { await reader.cancel(); } catch {}
          try { controller.abort(); } catch {}
          throw Object.assign(new Error('HTTP response exceeded 5 MB streaming limit.'), { code: 'RESPONSE_TOO_LARGE', status: 0 });
        }
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
      return text;
    } finally {
      try { reader.releaseLock(); } catch {}
    }
  }
  const text = await res.text();
  if (Buffer.byteLength ? Buffer.byteLength(text, 'utf8') > maxBytes : text.length > maxBytes) {
    throw Object.assign(new Error('HTTP response exceeded 5 MB safety limit.'), { code: 'RESPONSE_TOO_LARGE', status: 0 });
  }
  return text;
}

export async function safeSparkFetch({
  fetchImpl,
  url,
  method = 'GET',
  headers = {},
  body = undefined,
  timeoutMs = 10000,
  allowedHosts = null,
  controllers = null
}) {
  if (!fetchImpl) throw Object.assign(new Error('HTTP fetch is unavailable in this environment.'), { code: 'NO_FETCH', status: 0 });

  let currentUrl;
  try { currentUrl = new URL(url); } catch { throw Object.assign(new Error(`Invalid fetch URL: "${url}"`), { code: 'INVALID_URL', status: 0 }); }
  checkHostAllowed(currentUrl, allowedHosts);

  const controller = new AbortController();
  controllers?.add(controller);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let reqHeaders = { ...headers };
  let reqMethod = String(method || 'GET').toUpperCase();
  let reqBody = body;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetchImpl(currentUrl.href, {
        method: reqMethod,
        headers: reqHeaders,
        body: reqBody,
        redirect: 'manual',
        signal: controller.signal
      });

      // Handle explicit 3xx redirects BEFORE following
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers?.get?.('location') || res.headers?.location;
        if (!loc) throw Object.assign(new Error(`Redirect (${res.status}) missing Location header.`), { code: 'BAD_REDIRECT', status: res.status });
        if (hop === MAX_REDIRECTS) throw Object.assign(new Error(`Too many redirects (max ${MAX_REDIRECTS}).`), { code: 'TOO_MANY_REDIRECTS', status: res.status });
        const nextUrl = new URL(loc, currentUrl);
        // Validate destination host BEFORE making the request!
        try {
          checkHostAllowed(nextUrl, allowedHosts);
        } catch (err) {
          throw Object.assign(new Error(`Redirect to disallowed host "${nextUrl.hostname}" was blocked before following.`), { code: 'REDIRECT_BLOCKED', status: 0 });
        }
        // Strip sensitive headers when crossing origins
        if (nextUrl.origin !== currentUrl.origin) {
          const cleaned = {};
          for (const [k, v] of Object.entries(reqHeaders)) {
            if (!SENSITIVE_HEADERS.has(k.toLowerCase())) cleaned[k] = v;
          }
          reqHeaders = cleaned;
        }
        if (res.status === 303 || ((res.status === 301 || res.status === 302) && reqMethod === 'POST')) {
          reqMethod = 'GET';
          reqBody = undefined;
        }
        currentUrl = nextUrl;
        continue;
      }

      // Secondary guard if a mock/shim followed a redirect automatically
      if (res.url) {
        try {
          const finalUrl = new URL(res.url);
          checkHostAllowed(finalUrl, allowedHosts);
        } catch {
          throw Object.assign(new Error(`Redirect to disallowed host was blocked.`), { code: 'REDIRECT_BLOCKED', status: 0 });
        }
      }

      const text = await readStreamWithLimit(res, MAX_RESPONSE_BYTES, controller);
      if (!res.ok) {
        throw Object.assign(new Error(`HTTP ${res.status}: ${res.statusText || text.slice(0, 120)}`), { status: res.status, code: 'HTTP_ERROR' });
      }
      try {
        return JSON.parse(text, (k, v) => (FORBIDDEN_KEYS.has(k) ? undefined : v));
      } catch {
        return text;
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw Object.assign(new Error(`Request to ${currentUrl.hostname} timed out or was cancelled.`), { code: 'TIMEOUT', status: 0 });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    controllers?.delete(controller);
  }
}
