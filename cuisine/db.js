/**
 * Cuisine Intelligente — Couche de données locale (IndexedDB)
 * Schéma complet dès le jour 1, aligné sur ÉcoPanier Familial.
 */
(function (global) {
  'use strict';

  const DB_NAME = 'cuisine_intelligente_db_v1';
  const DB_VERSION = 1;

  // Exactement les mêmes 8 rayons que dans ÉcoPanier Familial
  const AISLES = [
    { id: 'fruits_legumes', label: 'Fruits & légumes' },
    { id: 'boulangerie', label: 'Boulangerie' },
    { id: 'boucherie', label: 'Boucherie & poisson' },
    { id: 'produits_laitiers', label: 'Produits laitiers' },
    { id: 'epicerie', label: 'Épicerie' },
    { id: 'surgeles', label: 'Surgelés' },
    { id: 'menager', label: 'Ménager' },
    { id: 'autres', label: 'Autres' }
  ];

  // Les 5 unités de base partagées avec ÉcoPanier
  const BASE_UNITS = ['ml', 'g', 'unité', 'œuf', 'rouleau'];

  // Règles non négociables : 3 provenances et 3 niveaux de confiance par champ
  const ORIGIN_TYPES = ['transcrite', 'adaptee', 'reconstituee'];
  const CONFIDENCE_LEVELS = ['confirmed', 'to_verify', 'ai_estimate'];

  // Allergènes prioritaires (Canada / Québec)
  const ALLERGENS = [
    'arachides',
    'noix',
    'lait',
    'oeufs',
    'ble_gluten',
    'soya',
    'sesame',
    'poissons',
    'crustaces',
    'sulfites',
    'moutarde'
  ];

  const SYNC_STORES = ['recipes', 'versions', 'dictionary', 'mealPlans', 'media'];
  const ALL_STORES = [...SYNC_STORES, 'cookSessions', 'settings'];

  let dbPromise = null;

  function generateId(prefix = 'id') {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now()}_${rand}`;
  }

  function open() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        // 1. Recettes (métadonnées générales, tags, référence livre/fiche)
        if (!db.objectStoreNames.contains('recipes')) {
          const store = db.createObjectStore('recipes', { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
          store.createIndex('deletedAt', 'deletedAt', { unique: false });
        }

        // 2. Versions de recettes (transcrite intouchable, adaptee, reconstituee)
        if (!db.objectStoreNames.contains('versions')) {
          const store = db.createObjectStore('versions', { keyPath: 'id' });
          store.createIndex('recipeId', 'recipeId', { unique: false });
          store.createIndex('originType', 'originType', { unique: false });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 3. Dictionnaire central des ingrédients (pont vers ÉcoPanier)
        if (!db.objectStoreNames.contains('dictionary')) {
          const store = db.createObjectStore('dictionary', { keyPath: 'id' });
          store.createIndex('canonicalName', 'canonicalName', { unique: false });
          store.createIndex('ecopanierKey', 'ecopanierKey', { unique: false });
          store.createIndex('aisleId', 'aisleId', { unique: false });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 4. Planification hebdomadaire (Mes repas)
        if (!db.objectStoreNames.contains('mealPlans')) {
          const store = db.createObjectStore('mealPlans', { keyPath: 'id' });
          store.createIndex('date', 'date', { unique: false });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 5. Médias hors ligne (photos de livres, fiches, assiettes)
        if (!db.objectStoreNames.contains('media')) {
          const store = db.createObjectStore('media', { keyPath: 'id' });
          store.createIndex('recipeId', 'recipeId', { unique: false });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }

        // 6. Session de cuisson active (minuteries absolues, rappels, brouillons)
        if (!db.objectStoreNames.contains('cookSessions')) {
          db.createObjectStore('cookSessions', { keyPath: 'id' });
        }

        // 7. Réglages locaux (URL du Worker, jeton, préférences vocales)
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return dbPromise;
  }

  function runTx(storeName, mode, operation) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const store = tx.objectStore(storeName);
          const req = operation(store);

          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        })
    );
  }

  async function get(storeName, key) {
    return runTx(storeName, 'readonly', (store) => store.get(key));
  }

  async function getAll(storeName, includeDeleted = false) {
    const items = await runTx(storeName, 'readonly', (store) => store.getAll());
    if (includeDeleted || storeName === 'settings' || storeName === 'cookSessions') {
      return items;
    }
    return items.filter((item) => !item.deletedAt);
  }

  async function put(storeName, record) {
    const now = Date.now();
    const cleanRecord =
      storeName === 'settings'
        ? { ...record, updatedAt: now }
        : {
            id: record.id || generateId(storeName.slice(0, 3)),
            deletedAt: null,
            ...record,
            updatedAt: record.updatedAt || now
          };

    await runTx(storeName, 'readwrite', (store) => store.put(cleanRecord));
    return cleanRecord;
  }

  // Suppression logique (tombstone) pour synchroniser sans conflit entre PC, iPhone et iPad
  async function softDelete(storeName, id) {
    const existing = await get(storeName, id);
    if (!existing) return null;
    const now = Date.now();
    const updated = { ...existing, deletedAt: now, updatedAt: now };
    await runTx(storeName, 'readwrite', (store) => store.put(updated));
    return updated;
  }

  // Règle non négociable : impossible d'écraser une version originale "transcrite"
  async function saveVersion(version) {
    if (!ORIGIN_TYPES.includes(version.originType)) {
      throw new Error(`Provenance invalide : ${version.originType}`);
    }

    if (version.id) {
      const existing = await get('versions', version.id);
      if (existing && existing.originType === 'transcrite') {
        throw new Error(
          "Règle non négociable : la version originale 'transcrite' ne peut jamais être écrasée. Crée une version fille 'adaptee'."
        );
      }
    }

    return put('versions', {
      parentVersionId: null,
      fieldConfidence: {},
      allergens: { detected: [], uncertainSource: false, warning: '' },
      miseEnPlace: [],
      prepAhead: [],
      steps: [],
      tastingNotes: [],
      ...version
    });
  }

  async function getVersionsForRecipe(recipeId) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('versions', 'readonly');
      const index = tx.objectStore('versions').index('recipeId');
      const req = index.getAll(recipeId);
      req.onsuccess = () => {
        const active = (req.result || []).filter((v) => !v.deletedAt);
        resolve(active);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getSetting(key, defaultValue = null) {
    const item = await get('settings', key);
    return item ? item.value : defaultValue;
  }

  async function setSetting(key, value) {
    await put('settings', { key, value });
    return value;
  }

  async function getStats() {
    const [recipes, versions, dictionary, mealPlans, media] = await Promise.all([
      getAll('recipes'),
      getAll('versions'),
      getAll('dictionary'),
      getAll('mealPlans'),
      getAll('media')
    ]);
    return {
      recipes: recipes.length,
      versions: versions.length,
      dictionary: dictionary.length,
      mealPlans: mealPlans.length,
      media: media.length
    };
  }

  // Exportation complète en JSON pour ne jamais enfermer tes recettes
  async function exportAll() {
    const stores = {};
    for (const name of ALL_STORES) {
      stores[name] = await getAll(name, true);
    }
    return {
      app: 'Cuisine Intelligente',
      dbName: DB_NAME,
      schemaVersion: DB_VERSION,
      exportedAt: new Date().toISOString(),
      stores
    };
  }

  // Fusion par enregistrement (conserve toujours la version la plus récente par ID)
  async function importAll(payload) {
    if (!payload || !payload.stores) {
      throw new Error('Fichier de sauvegarde invalide.');
    }
    let importedCount = 0;

    for (const name of SYNC_STORES) {
      const incomingList = payload.stores[name] || [];
      for (const incoming of incomingList) {
        if (!incoming || !incoming.id) continue;
        const local = await get(name, incoming.id);
        if (!local || (incoming.updatedAt || 0) > (local.updatedAt || 0)) {
          await runTx(name, 'readwrite', (store) => store.put(incoming));
          importedCount++;
        }
      }
    }
    return { importedCount };
  }

  global.CuisineDB = {
    DB_NAME,
    DB_VERSION,
    AISLES,
    BASE_UNITS,
    ORIGIN_TYPES,
    CONFIDENCE_LEVELS,
    ALLERGENS,
    generateId,
    open,
    get,
    getAll,
    put,
    softDelete,
    saveVersion,
    getVersionsForRecipe,
    getSetting,
    setSetting,
    getStats,
    exportAll,
    importAll
  };
})(window);
