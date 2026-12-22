/* Cuisine Intelligente — Module de synchronisation par enregistrement & passerelle IA
 * Protège localement les versions originales "transcrite" et n'expose aucune clé API IA.
 */
(function () {
  'use strict';

  const DB_NAME = 'cuisine_intelligente_db_v1';
  const DEFAULT_WORKER_URL = 'https://ecopanier-sync.marclouisseize.workers.dev';

  const ROUTE_CONFIG = {
    recipes: { path: '/recipes', stores: ['recipes'] },
    versions: { path: '/versions', stores: ['versions'] },
    dictionary: { path: '/dictionary', stores: ['dictionary'] },
    mealPlans: { path: '/meal-plans', stores: ['mealPlans', 'meal_plans'] },
  };

  let _cachedDb = null;

  function normalizeWorkerUrl(raw) {
    return String(raw || DEFAULT_WORKER_URL)
      .trim()
      .replace(/\/(health|ai\/capture|ai\/reconstruct|recipes|versions|dictionary|meal-plans|cook-command|grocery\/merge-week)\/?$/i, '')
      .replace(/\/+$/, '');
  }

  async function readSetting(key, fallback = '') {
    try {
      if (window.CuisineDB && typeof window.CuisineDB.getSetting === 'function') {
        const val = await window.CuisineDB.getSetting(key, fallback);
        return val === undefined || val === null ? fallback : val;
      }
    } catch {}
    try {
      const raw = localStorage.getItem(`cuisine_setting_${key}`);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  async function writeSetting(key, value) {
    try {
      if (window.CuisineDB && typeof window.CuisineDB.setSetting === 'function') {
        await window.CuisineDB.setSetting(key, value);
        return;
      }
    } catch {}
    try {
      localStorage.setItem(`cuisine_setting_${key}`, JSON.stringify(value));
    } catch {}
  }

  async function getConfig() {
    const workerUrl = normalizeWorkerUrl(await readSetting('workerUrl', DEFAULT_WORKER_URL));
    const cuisineToken = String((await readSetting('cuisineToken', '')) || '').trim();
    return { workerUrl, cuisineToken };
  }

  async function saveConfig({ workerUrl, cuisineToken }) {
    const cleanUrl = normalizeWorkerUrl(workerUrl);
    await writeSetting('workerUrl', cleanUrl);
    if (cuisineToken !== undefined) {
      await writeSetting('cuisineToken', String(cuisineToken || '').trim());
    }
    return getConfig();
  }

  async function fetchJson(url, options = {}, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        ...options,
        signal: controller.signal,
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      return { res, data, rawText: text };
    } finally {
      clearTimeout(timer);
    }
  }

  function buildHeaders(token, extra = {}) {
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (token) headers['X-Cuisine-Token'] = token;
    return headers;
  }

  // ---------- Accès IndexedDB défensif (compatible avec tout db.js) ----------
  async function getDb() {
    if (_cachedDb && _cachedDb.objectStoreNames) return _cachedDb;
    if (window.CuisineDB && typeof window.CuisineDB.open === 'function') {
      const maybeDb = await window.CuisineDB.open();
      if (maybeDb && maybeDb.objectStoreNames) {
        _cachedDb = maybeDb;
        return _cachedDb;
      }
    }
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME);
      req.onsuccess = () => {
        _cachedDb = req.result;
        resolve(_cachedDb);
      };
      req.onerror = () => reject(req.error || new Error('Ouverture IndexedDB impossible'));
    });
  }

  function resolveStoreName(db, candidates) {
    return candidates.find((name) => db.objectStoreNames.contains(name)) || null;
  }

  function idbGetAll(db, storeName) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
  }

  function idbGet(db, storeName, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function idbPut(db, storeName, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  // ---------- Diagnostic & authentification ----------
  async function checkHealth(overrideUrl) {
    const cfg = await getConfig();
    const base = normalizeWorkerUrl(overrideUrl || cfg.workerUrl);

    if (!navigator.onLine) {
      return { ok: false, offline: true, base, error: 'Hors ligne (mode avion).' };
    }

    try {
      const { res, data } = await fetchJson(`${base}/health`, { method: 'GET' }, 8000);
      if (!res.ok) {
        return { ok: false, status: res.status, base, error: `Réponse serveur ${res.status}.` };
      }
      if (!data || !data.ok) {
        return { ok: false, status: res.status, base, error: 'Réponse /health invalide.' };
      }
      return { ok: true, base, ...data };
    } catch (err) {
      return {
        ok: false,
        base,
        error: err.name === 'AbortError' ? 'Délai dépassé.' : 'Impossible de joindre le Worker.',
      };
    }
  }

  // Lecture légère sans aucune écriture GitHub : valide CUISINE_TOKEN
  async function testAuth(overrideUrl, overrideToken) {
    const cfg = await getConfig();
    const base = normalizeWorkerUrl(overrideUrl || cfg.workerUrl);
    const token = overrideToken !== undefined ? String(overrideToken).trim() : cfg.cuisineToken;

    if (!navigator.onLine) {
      return { ok: false, offline: true, error: 'Hors ligne (mode avion).' };
    }
    if (!token) {
      return { ok: false, missingToken: true, error: 'Aucun CUISINE_TOKEN enregistré.' };
    }

    try {
      const { res, data } = await fetchJson(
        `${base}/recipes?since=9999999999999`,
        { method: 'GET', headers: buildHeaders(token) },
        10000
      );

      if (res.status === 401) {
        return { ok: false, unauthorized: true, status: 401, error: 'Jeton refusé (401).' };
      }
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          status: res.status,
          error: data?.error || `Erreur serveur (${res.status}).`,
        };
      }
      return { ok: true, serverTime: data.serverTime || Date.now() };
    } catch (err) {
      return {
        ok: false,
        error: err.name === 'AbortError' ? 'Délai dépassé.' : err.message || 'Erreur réseau.',
      };
    }
  }

  // ---------- Synchro par enregistrement ----------
  async function syncCollection(routeKey, { forceFull = false, batchSize = 50 } = {}) {
    const route = ROUTE_CONFIG[routeKey];
    if (!route) throw new Error(`Route inconnue : ${routeKey}`);

    const cfg = await getConfig();
    if (!navigator.onLine) {
      return { ok: false, routeKey, offline: true, error: 'Hors ligne.' };
    }
    if (!cfg.cuisineToken) {
      return { ok: false, routeKey, missingToken: true, error: 'CUISINE_TOKEN requis.' };
    }

    const db = await getDb();
    const storeName = resolveStoreName(db, route.stores);
    if (!storeName) {
      return { ok: true, routeKey, skipped: true, reason: 'store_missing', pushed: 0, pulled: 0 };
    }

    const pushCursorKey = `sync_push_${routeKey}`;
    const pullCursorKey = `sync_pull_${routeKey}`;
    const lastPushLocal = forceFull ? 0 : Number(await readSetting(pushCursorKey, 0)) || 0;
    const lastPullServer = forceFull ? 0 : Number(await readSetting(pullCursorKey, 0)) || 0;

    let pushed = 0;
    let rejected = [];

    // 1. PUSH des enregistrements locaux modifiés
    const localItems = await idbGetAll(db, storeName);
    const toPush = localItems.filter((item) => item && item.id && (item.updatedAt || 0) > lastPushLocal);

    if (toPush.length > 0) {
      let maxPushedTs = lastPushLocal;
      for (let i = 0; i < toPush.length; i += batchSize) {
        const chunk = toPush.slice(i, i + batchSize);
        const { res, data } = await fetchJson(
          `${cfg.workerUrl}${route.path}`,
          {
            method: 'POST',
            headers: buildHeaders(cfg.cuisineToken),
            body: JSON.stringify({ items: chunk }),
          },
          25000
        );

        if (res.status === 401) {
          return { ok: false, routeKey, unauthorized: true, error: 'Jeton refusé (401).' };
        }
        if (!res.ok || !data?.ok) {
          return {
            ok: false,
            routeKey,
            status: res.status,
            error: data?.error || `Échec envoi ${routeKey} (${res.status}).`,
          };
        }

        pushed += Number(data.merged || 0);
        if (Array.isArray(data.rejected)) rejected = rejected.concat(data.rejected);
        for (const item of chunk) {
          if ((item.updatedAt || 0) > maxPushedTs) maxPushedTs = item.updatedAt;
        }
      }
      await writeSetting(pushCursorKey, maxPushedTs);
    }

    // 2. PULL incrémental avec marge de 2s contre le décalage d'horloge
    const sinceParam = lastPullServer > 2000 ? lastPullServer - 2000 : 0;
    const { res: pullRes, data: pullData } = await fetchJson(
      `${cfg.workerUrl}${route.path}?since=${sinceParam}`,
      { method: 'GET', headers: buildHeaders(cfg.cuisineToken) },
      25000
    );

    if (pullRes.status === 401) {
      return { ok: false, routeKey, unauthorized: true, error: 'Jeton refusé (401).' };
    }
    if (!pullRes.ok || !pullData?.ok) {
      return {
        ok: false,
        routeKey,
        status: pullRes.status,
        error: pullData?.error || `Échec lecture ${routeKey} (${pullRes.status}).`,
      };
    }

    let pulled = 0;
    let skippedProtected = 0;
    const remoteItems = Array.isArray(pullData.items) ? pullData.items : [];

    for (const remote of remoteItems) {
      if (!remote || !remote.id) continue;
      const existing = await idbGet(db, storeName, remote.id);

      // Règle non négociable : ne jamais écraser une version originale "transcrite"
      if (
        routeKey === 'versions' &&
        existing &&
        existing.originType === 'transcrite' &&
        !remote.deletedAt
      ) {
        skippedProtected++;
        continue;
      }

      if (!existing || (remote.updatedAt || 0) > (existing.updatedAt || 0)) {
        await idbPut(db, storeName, {
          ...remote,
          updatedAt: remote.updatedAt || Date.now(),
        });
        pulled++;
      }
    }

    await writeSetting(pullCursorKey, pullData.serverTime || Date.now());

    return {
      ok: true,
      routeKey,
      pushed,
      pulled,
      rejected,
      skippedProtected,
      serverTime: pullData.serverTime || Date.now(),
    };
  }

  async function syncAll({ forceFull = false } = {}) {
    if (!navigator.onLine) {
      return { ok: false, offline: true, error: 'Hors ligne (mode avion).' };
    }
    const cfg = await getConfig();
    if (!cfg.cuisineToken) {
      return { ok: false, missingToken: true, error: 'Configure ton CUISINE_TOKEN dans ⚙️.' };
    }

    const keys = Object.keys(ROUTE_CONFIG);
    const results = {};
    let totalPushed = 0;
    let totalPulled = 0;
    let totalProtected = 0;

    for (const key of keys) {
      const r = await syncCollection(key, { forceFull });
      results[key] = r;
      if (!r.ok) {
        return { ok: false, failedRoute: key, error: r.error, unauthorized: r.unauthorized, results };
      }
      totalPushed += r.pushed || 0;
      totalPulled += r.pulled || 0;
      totalProtected += r.skippedProtected || 0;
    }

    await writeSetting('lastSyncAt', Date.now());
    return { ok: true, totalPushed, totalPulled, totalProtected, results };
  }

  // ---------- Passerelle Capture IA (avec découpage en lots pour livres) ----------
  async function capture({
    text = '',
    images = [],
    sourceRef = '',
    sourceBrand = 'autre',
    autoProposeLogical = true,
    batchSize = 2,
    onProgress = null,
  } = {}) {
    const cfg = await getConfig();
    if (!navigator.onLine) {
      return { ok: false, offline: true, error: 'Connexion Internet requise pour la capture IA.' };
    }
    if (!cfg.cuisineToken) {
      return { ok: false, missingToken: true, error: 'Renseigne ton CUISINE_TOKEN dans ⚙️.' };
    }

    const cleanImages = Array.isArray(images) ? images : [];
    const cleanText = String(text || '').trim();
    if (!cleanText && cleanImages.length === 0) {
      return { ok: false, error: 'Ajoute du texte ou au moins une photo.' };
    }

    const safeBatchSize = Math.max(1, Math.min(6, Number(batchSize) || 2));
    const batches = cleanImages.length
      ? Array.from({ length: Math.ceil(cleanImages.length / safeBatchSize) }, (_, i) =>
          cleanImages.slice(i * safeBatchSize, (i + 1) * safeBatchSize)
        )
      : [[]];

    const collectedRecipes = [];
    const collectedWarnings = [];
    let modelUsed = null;

    for (let i = 0; i < batches.length; i++) {
      if (typeof onProgress === 'function') {
        onProgress({
          batchIndex: i + 1,
          totalBatches: batches.length,
          doneImages: i * safeBatchSize,
          totalImages: cleanImages.length,
        });
      }

      const { res, data } = await fetchJson(
        `${cfg.workerUrl}/ai/capture`,
        {
          method: 'POST',
          headers: buildHeaders(cfg.cuisineToken),
          body: JSON.stringify({
            text: i === 0 ? cleanText : '',
            images: batches[i],
            sourceRef,
            sourceBrand,
            autoProposeLogical,
          }),
        },
        90000
      );

      if (res.status === 401) {
        return {
          ok: false,
          unauthorized: true,
          error: 'CUISINE_TOKEN refusé (401). Vérifie ton mot de passe dans ⚙️.',
          partialRecipes: collectedRecipes,
          warnings: collectedWarnings,
        };
      }
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          status: res.status,
          error: data?.error || `Erreur Capture IA (${res.status}).`,
          details: data?.details || null,
          failedBatch: i + 1,
          partialRecipes: collectedRecipes,
          warnings: collectedWarnings,
        };
      }

      modelUsed = data.model || modelUsed;
      if (Array.isArray(data.recipes)) collectedRecipes.push(...data.recipes);
      if (Array.isArray(data.warnings)) collectedWarnings.push(...data.warnings);
    }

    if (typeof onProgress === 'function') {
      onProgress({
        batchIndex: batches.length,
        totalBatches: batches.length,
        doneImages: cleanImages.length,
        totalImages: cleanImages.length,
      });
    }

    return {
      ok: true,
      model: modelUsed,
      recipes: collectedRecipes,
      warnings: collectedWarnings,
      batchCount: batches.length,
    };
  }

  // ---------- Relais préparés pour les Étapes 2 et 4 ----------
  async function sendCookCommand({ id, source = 'touch', text, createdAt }) {
    const cfg = await getConfig();
    const { res, data } = await fetchJson(
      `${cfg.workerUrl}/cook-command`,
      {
        method: 'POST',
        headers: buildHeaders(cfg.cuisineToken),
        body: JSON.stringify({ id, source, text, createdAt: createdAt || Date.now() }),
      },
      10000
    );
    return res.ok && data?.ok ? data : { ok: false, status: res.status, error: data?.error || 'Erreur commande.' };
  }

  async function pollCookCommands(since = 0) {
    const cfg = await getConfig();
    const { res, data } = await fetchJson(
      `${cfg.workerUrl}/cook-command?since=${Number(since) || 0}`,
      { method: 'GET', headers: buildHeaders(cfg.cuisineToken) },
      10000
    );
    return res.ok && data?.ok ? data : { ok: false, status: res.status, error: data?.error || 'Erreur polling.' };
  }

  async function mergeWeekGrocery(items = []) {
    const cfg = await getConfig();
    const { res, data } = await fetchJson(
      `${cfg.workerUrl}/grocery/merge-week`,
      {
        method: 'POST',
        headers: buildHeaders(cfg.cuisineToken),
        body: JSON.stringify({ items }),
      },
      20000
    );
    return res.ok && data?.ok ? data : { ok: false, status: res.status, error: data?.error || 'Erreur fusion épicerie.' };
  }

  window.CuisineSync = {
    DEFAULT_WORKER_URL,
    normalizeWorkerUrl,
    getConfig,
    saveConfig,
    checkHealth,
    testAuth,
    syncCollection,
    syncAll,
    capture,
    sendCookCommand,
    pollCookCommands,
    mergeWeekGrocery,
  };
})();
