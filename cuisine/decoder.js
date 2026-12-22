/* Cuisine Intelligente — Décodeur logique hors ligne v2.1
 * Gère HelloFresh / Goodfood / Cook it, textes bruts ET copier-coller complets de pages web (ex. Ricardo).
 * Préserve intactes les versions "adaptee" déjà structurées par l'IA (2 passes),
 * évite le sur-découpage en 27 micro-lignes et corrige l'ordre de cuisson hors ligne.
 */
(function () {
  'use strict';

  const VERSION = '2.1';
  const ALLERGEN_WARNING =
    'Détection indicative uniquement — aucune garantie d’absence d’allergènes ou de traces croisées. Vérifie toujours les emballages.';

  const VALID_PHASES = new Set(['mise_en_place', 'cuisson', 'finition']);

  function norm(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/œ/g, 'oe')
      .replace(/æ/g, 'ae')
      .replace(/[’‘]/g, "'")
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function hasWord(normStr, pattern) {
    return new RegExp(`(?:^|[^a-z0-9])(?:${pattern})(?=$|[^a-z0-9])`, 'i').test(normStr);
  }

  function stripBullet(line) {
    return String(line || '')
      .replace(/^[\s•\-*–·▪▫]+/, '')
      .trim();
  }

  // ---------- 1. Allergènes courants (Canada / Québec) ----------
  const ALLERGEN_RULES = [
    {
      id: 'arachides',
      patterns: "arachides?|cacahuetes?|beurre d'arachides?|sauce aux arachides?",
      exclude: [],
    },
    {
      id: 'noix',
      patterns:
        "amandes?|noix|pacanes?|cajou|pistaches?|noisettes?|pignons?|macadamia|praline|beurre d'amandes?|beurre de cajou",
      exclude: ['noix de muscade', 'noix de coco', 'creme de coco', 'lait de coco'],
    },
    {
      id: 'lait',
      patterns:
        'lait|beurre|creme|fromage|parmesan|cheddar|mozzarella|feta|yogourt|yaourt|ricotta|babeurre|lactoserum|ghee|mascarpone|brie|gruyere|emmental|halloumi|provolone|gouda|monterey|queso',
      exclude: [
        'cuillere a creme glacee',
        'lait de coco',
        "lait d'amande",
        "lait d'amandes",
        "lait d'avoine",
        'lait de soya',
        'lait de soja',
        'lait de riz',
        'creme de coco',
        'creme de noix de coco',
        "beurre d'arachide",
        "beurre d'arachides",
        "beurre d'amande",
        "beurre d'amandes",
        'beurre de cajou',
        'beurre de cacao',
        'beurre de sesame',
        'beurre de tournesol',
        'beurre vegetal',
        'sans produits laitiers',
      ],
    },
    {
      id: 'oeufs',
      patterns: 'oeufs?|mayonnaise|mayo|meringue|aioli',
      exclude: ['sans oeuf', 'sans oeufs'],
    },
    {
      id: 'ble_gluten',
      patterns:
        'ble|farine|pates|spaghetti|linguine|penne|rigatoni|fusilli|macaroni|fettuccine|orzo|lasagne|couscous|boulgour|orge|seigle|tortillas?|pitas?|pain|chapelure|panko|ramen|udon|naan|brioche|biere|gluten|seitan|pate feuilletee|pate brisee|pate a pizza|pate a tarte|croutons?|ravioli|gnocchi|dumplings?|wonton',
      exclude: [
        'sans gluten',
        'farine de riz',
        'farine de mais',
        "farine d'amande",
        "farine d'amandes",
        'farine de pois chiches?',
        'farine de sarrasin',
        'farine de coco',
        'pates de riz',
        'nouilles de riz',
        'vermicelles de riz',
        'sauce soya sans gluten',
      ],
    },
    {
      id: 'soya',
      patterns: 'soya|soja|tofu|tempeh|edamame|miso|tamari|teriyaki|hoisin|shoyu|sauce soya|sauce soja',
      exclude: [],
    },
    {
      id: 'sesame',
      patterns: 'sesame|tahini|gomasio',
      exclude: [],
    },
    {
      id: 'poissons',
      patterns:
        'poissons?|saumon|morue|thon|truite|tilapia|aiglefin|fletan|bar|sardines?|anchois|maquereau|goberge|sauce de poisson|worcestershire|dashi',
      exclude: [],
    },
    {
      id: 'crustaces',
      patterns: 'crevettes?|homard|crabe|langoustines?|ecrevisses?|scampi',
      exclude: [],
    },
    {
      id: 'sulfites',
      patterns:
        'sulfites?|vin blanc|vin rouge|vin de cuisine|vinaigre de vin|vinaigre balsamique|abricots? secs?|raisins? secs?|fruits? seches?',
      exclude: ['vinaigre de riz', 'vinaigre de cidre', 'vinaigre blanc'],
    },
    {
      id: 'moutarde',
      patterns: 'moutarde|dijon',
      exclude: [],
    },
  ];

  function detectAllergens(text) {
    const base = norm(text);
    if (!base) return [];
    const found = [];

    for (const rule of ALLERGEN_RULES) {
      let cleaned = base;
      for (const exc of rule.exclude) {
        cleaned = cleaned.replace(new RegExp(exc, 'g'), ' ');
      }
      if (hasWord(cleaned, rule.patterns)) {
        found.push(rule.id);
      }
    }
    return [...new Set(found)];
  }

  // ---------- 2. Sachets / kits mystères -> équivalents maison québécois ----------
  const MYSTERY_KITS = [
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:mexicain|taco|fajita)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1 c. à thé paprika, 1 c. à thé cumin, ½ c. à thé origan séché, ½ c. à thé poudre d’ail, ½ c. à thé poudre d’oignon, pincée de cayenne.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:cajun|creole)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1 c. à thé paprika fumé, ½ c. à thé poudre d’ail, ½ c. à thé poudre d’oignon, ½ c. à thé thym, ½ c. à thé origan, poivre noir, pincée de cayenne.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:italien|toscan)|herbes italiennes',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1 c. à thé origan, 1 c. à thé basilic, ½ c. à thé thym, ½ c. à thé romarin séchés, pincée de poudre d’ail.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:mediterraneen|grec)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1½ c. à thé origan séché, ½ c. à thé poudre d’ail, ½ c. à thé thym, ¼ c. à thé aneth séché, pincée de zeste de citron.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:shawarma|moyen.?orient|ras el hanout|marocain)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1 c. à thé cumin, ½ c. à thé coriandre moulue, ½ c. à thé paprika, ½ c. à thé curcuma, ¼ c. à thé poudre d’ail, pincée de cannelle.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:indien|cari|curry|garam masala|tandoori|tikka)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1½ c. à thé poudre de cari, ½ c. à thé cumin, ½ c. à thé coriandre, ¼ c. à thé gingembre moulu, pincée de cannelle.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:thai|asiatique|cinq epices|5 epices|chinois|wok)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1 c. à thé gingembre moulu, ½ c. à thé poudre d’ail, ½ c. à thé coriandre moulue, ½ c. à thé paprika, pincée de flocons de chili.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:bbq|barbecue|fume|sud.?ouest)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1 c. à thé paprika fumé, 1 c. à thé cassonade, ½ c. à thé poudre d’ail, ½ c. à thé poudre d’oignon, ¼ c. à thé cumin, poivre.',
      extraAllergens: [],
    },
    {
      pattern: '(?:melange|assaisonnement|epices).{0,22}(?:steak|montreal)',
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1 c. à thé poivre concassé, ½ c. à thé poudre d’ail, ½ c. à thé graines de coriandre, ½ c. à thé gros sel, ¼ c. à thé flocons d’oignon et aneth.',
      extraAllergens: [],
    },
    {
      pattern: "zaatar|za'atar",
      substitute:
        'Estimation maison (par 1 c. à soupe) : 1½ c. à thé thym séché, ½ c. à thé origan, 1 c. à thé graines de sésame grillées, ¼ c. à thé zeste de citron séché (ou sumac).',
      extraAllergens: ['sesame'],
    },
    {
      pattern: 'concentre de bouillon',
      substitute:
        'Estimation maison : remplacer chaque sachet (~15 ml) par ½ cube de bouillon (poulet, bœuf ou légumes) ou 125 à 250 ml de bouillon liquide réduit en sel (ex. Campbell’s ou Knorr au Québec). Vérifier gluten/soya/sulfites.',
      extraAllergens: ['soya'],
    },
    {
      pattern:
        '(?:melange|assaisonnement|sachet|poudre).{0,18}(?:de sauce|de vinaigrette|a trempette|maison|gourmet|hellofresh|goodfood|cook it)',
      substitute:
        'Sachet commercial non détaillé — vérifier l’étiquette exacte ou ajuster avec une base maison équivalente (herbes, ail, citron, moutarde ou bouillon selon la recette).',
      extraAllergens: [],
    },
    {
      pattern: 'epices.{0,12}(?:maison|du chef|secretes?|speciales?)',
      substitute:
        'Mélange d’épices non détaillé — estimation à valider selon le profil de saveur de la fiche et les allergènes indiqués sur le sachet.',
      extraAllergens: [],
    },
    {
      pattern: '(?:glacage|sauce).{0,18}(?:maison|du chef|secrete|asiatique|thai|erable.?soya|miso.?sesame)',
      substitute:
        'Estimation maison : vérifier la composition du sachet; pour une base érable-soya rapide, mélanger 2 c. à soupe sauce soya, 1 c. à soupe sirop d’érable du Québec et 1 c. à thé vinaigre de riz.',
      extraAllergens: ['soya'],
    },
  ];

  function detectMysteryKit(text) {
    const n = norm(text);
    for (const kit of MYSTERY_KITS) {
      if (new RegExp(kit.pattern, 'i').test(n)) {
        return {
          isMysteryKit: true,
          suggestedSubstitute: kit.substitute,
          extraAllergens: kit.extraAllergens,
        };
      }
    }
    return { isMysteryKit: false, suggestedSubstitute: null, extraAllergens: [] };
  }

  function detectSourceBrand(rawText) {
    const n = norm(rawText);
    if (n.includes('hellofresh') || n.includes('hello fresh')) return 'HelloFresh';
    if (n.includes('goodfood') || n.includes('good food') || n.includes('marche goodfood')) return 'Goodfood';
    if (n.includes('cook it') || n.includes('cookit')) return 'Cook it';
    if (n.includes('ricardo')) return 'Ricardo';
    if (hasWord(n, 'page|chapitre|edition|isbn')) return 'livre';
    return 'autre';
  }

  // ---------- 3. Analyse des ingrédients ----------
  const UNICODE_FRACTIONS = {
    '½': 0.5,
    '¼': 0.25,
    '¾': 0.75,
    '⅓': 0.333,
    '⅔': 0.667,
    '⅛': 0.125,
    '⅜': 0.375,
    '⅝': 0.625,
    '⅞': 0.875,
  };

  function parseQtyValue(rawQty) {
    const s = String(rawQty || '').trim();
    if (!s) return null;
    if (/(?:à|-|–)/i.test(s)) return s.replace(/\s+/g, ' ').replace(/\s*[-–]\s*/g, '-');

    let total = 0;
    const parts = s.split(/\s+/);
    for (const p of parts) {
      if (UNICODE_FRACTIONS[p] !== undefined) {
        total += UNICODE_FRACTIONS[p];
      } else if (/^\d+\/\d+$/.test(p)) {
        const [a, b] = p.split('/').map(Number);
        if (b > 0) total += a / b;
      } else {
        const n = Number(p.replace(',', '.'));
        if (Number.isFinite(n)) total += n;
        else return s;
      }
    }
    return Math.round(total * 1000) / 1000;
  }

  const END_BOUND = "(?=$|[\\s.,';()/])";
  const UNIT_DEFS = [
    { re: new RegExp(`^(?:c\\.\\s*à\\s*soupe|c\\.\\s*à\\s*s\\.?|cuillères?\\s*à\\s*soupe|cs)${END_BOUND}`, 'i'), unit: 'c. à soupe' },
    { re: new RegExp(`^(?:c\\.\\s*à\\s*thé|c\\.\\s*à\\s*t\\.?|cuillères?\\s*à\\s*thé|ct)${END_BOUND}`, 'i'), unit: 'c. à thé' },
    { re: new RegExp(`^(?:c\\.\\s*à\\s*café|cuillères?\\s*à\\s*café)${END_BOUND}`, 'i'), unit: 'c. à café' },
    { re: new RegExp(`^(?:tasses?|ts)${END_BOUND}`, 'i'), unit: 'tasse' },
    { re: /^(?:ml|mL|millilitres?)(?=$|[\s.,'/()])/, unit: 'ml' },
    { re: /^(?:cl|centilitres?)(?=$|[\s.,'/()])/i, unit: 'cl' },
    { re: /^(?:L|l|litres?)(?=$|[\s.,'/()])/, unit: 'L' },
    { re: /^(?:kg|kilogrammes?)(?=$|[\s.,'/()])/i, unit: 'kg' },
    { re: /^(?:g|gr|grammes?)(?=$|[\s.,'/()])/i, unit: 'g' },
    { re: /^(?:oz|onces?)(?=$|[\s.,'/()])/i, unit: 'oz' },
    { re: /^(?:lb|livres?)(?=$|[\s.,'/()])/i, unit: 'lb' },
    { re: new RegExp(`^(?:gousses?)${END_BOUND}`, 'i'), unit: 'gousse' },
    { re: new RegExp(`^(?:têtes?)${END_BOUND}`, 'i'), unit: 'tête' },
    { re: new RegExp(`^(?:bâtons?)${END_BOUND}`, 'i'), unit: 'bâton' },
    { re: new RegExp(`^(?:feuilles?)${END_BOUND}`, 'i'), unit: 'feuille' },
    { re: new RegExp(`^(?:bo[iî]tes?)${END_BOUND}`, 'i'), unit: 'boîte' },
    { re: new RegExp(`^(?:conserves?)${END_BOUND}`, 'i'), unit: 'conserve' },
    { re: new RegExp(`^(?:sachets?)${END_BOUND}`, 'i'), unit: 'sachet' },
    { re: new RegExp(`^(?:paquets?|pqts?)${END_BOUND}`, 'i'), unit: 'paquet' },
    { re: new RegExp(`^(?:bocaux|bocal|pots?)${END_BOUND}`, 'i'), unit: 'bocal' },
    { re: new RegExp(`^(?:bouteilles?)${END_BOUND}`, 'i'), unit: 'bouteille' },
    { re: new RegExp(`^(?:bottes?)${END_BOUND}`, 'i'), unit: 'botte' },
    { re: new RegExp(`^(?:tranches?)${END_BOUND}`, 'i'), unit: 'tranche' },
    { re: new RegExp(`^(?:morceaux?)${END_BOUND}`, 'i'), unit: 'morceau' },
    { re: new RegExp(`^(?:pincées?)${END_BOUND}`, 'i'), unit: 'pincée' },
    { re: new RegExp(`^(?:branches?|brins?)${END_BOUND}`, 'i'), unit: 'branche' },
    { re: new RegExp(`^(?:cubes?)${END_BOUND}`, 'i'), unit: 'cube' },
    { re: new RegExp(`^(?:poitrines?)${END_BOUND}`, 'i'), unit: 'poitrine' },
    { re: new RegExp(`^(?:filets?)${END_BOUND}`, 'i'), unit: 'filet' },
    { re: new RegExp(`^(?:unités?)${END_BOUND}`, 'i'), unit: 'unité' },
  ];

  const COMMERCIAL_PACK_RE = /\b(?:boite|conserve|sachet|paquet|bocal|bouteille|bloc|sac|barquette|format|pot)\b/i;

  function buildNormalizedHint(name) {
    return norm(name)
      .replace(
        /\b(?:de|du|des|d'|la|le|les|un|une|l'|frais|fraiche|fraiches|bio|petit|petite|petits|petites|gros|grosse|grand|grande|moyen|moyenne|environ|env)\b/g,
        ' '
      )
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseIngredientLine(rawLine, group = null) {
    const cleaned = stripBullet(rawLine);
    if (!cleaned) return null;

    let qty = null;
    let unit = null;
    let altMeasure = null;
    let rest = cleaned;

    const qtyMatch = cleaned.match(
      /^((?:\d+(?:[.,]\d+)?\s+)?(?:\d+\s*\/\s*\d+|[½¼¾⅓⅔⅛⅜⅝⅞]|\d+(?:[.,]\d+)?)(?:\s*(?:à|-|–)\s*(?:\d+\s*\/\s*\d+|[½¼¾⅓⅔⅛⅜⅝⅞]|\d+(?:[.,]\d+)?))?)\s*(.*)$/i
    );
    if (qtyMatch) {
      qty = parseQtyValue(qtyMatch[1]);
      rest = qtyMatch[2].trim();
    }

    for (const def of UNIT_DEFS) {
      const m = rest.match(def.re);
      if (m) {
        unit = def.unit;
        rest = rest.slice(m[0].length).trim();
        break;
      }
    }

    const altM = rest.match(/^\(([^)]{1,28})\)\s*(.*)$/);
    if (altM && /\d|[½¼¾⅓⅔]/.test(altM[1])) {
      altMeasure = altM[1].trim();
      rest = altM[2].trim();
    }

    rest = rest.replace(/^(?:de\s+|du\s+|des\s+|d['’]\s*)/i, '').trim();

    let name = rest;
    let prep = null;
    const commaIdx = rest.indexOf(',');
    if (commaIdx > 0) {
      name = rest.slice(0, commaIdx).trim();
      prep = rest.slice(commaIdx + 1).trim() || null;
    }

    const isToTaste = /\b(?:au gout|selon le gout|au besoin|facultatif)\b/i.test(norm(cleaned));
    const hasUncertainMarker = /(?:\?\?|illisible|\[|\benv\.?\b)/i.test(norm(cleaned));

    const mystery = detectMysteryKit(cleaned);
    const allergens = [...new Set([...detectAllergens(cleaned), ...mystery.extraAllergens])];
    const isCommercialPack =
      mystery.isMysteryKit ||
      COMMERCIAL_PACK_RE.test(norm(unit || '')) ||
      COMMERCIAL_PACK_RE.test(norm(cleaned));

    let confidence = 'confirmed';
    let note = null;
    if (mystery.isMysteryKit) {
      confidence = 'ai_estimate';
      note = 'Sachet/mélange commercial : équivalent maison estimé (vérifier allergènes sur le paquet).';
    } else if (hasUncertainMarker || (qty === null && !isToTaste && !unit)) {
      confidence = 'to_verify';
      note = qty === null ? 'Quantité non précisée dans la source — à vérifier.' : 'Quantité approximative à vérifier.';
    }

    const item = {
      raw: cleaned,
      qty,
      unit,
      name: name || cleaned,
      prep,
      normalizedHint: buildNormalizedHint(name || cleaned),
      isCommercialPack,
      isMysteryKit: mystery.isMysteryKit,
      suggestedSubstitute: mystery.suggestedSubstitute,
      allergens,
      confidence,
      note,
    };
    if (altMeasure) item.altMeasure = altMeasure;
    if (group) item.group = group;
    return item;
  }

  // ---------- 4. Voix fr-CA sans abréviations ambigües (Règle 7) ----------
  const SMALL_NUM_FR = {
    '1': 'une',
    '2': 'deux',
    '3': 'trois',
    '4': 'quatre',
    '5': 'cinq',
    '6': 'six',
    '7': 'sept',
    '8': 'huit',
    '9': 'neuf',
    '10': 'dix',
  };

  function numToFrWord(numStr, feminine = true) {
    const k = String(numStr || '').trim();
    if (k === '1') return feminine ? 'une' : 'un';
    return SMALL_NUM_FR[k] || k;
  }

  function toSpokenTextFrCA(text) {
    let s = String(text || '').trim();
    if (!s) return '';

    s = s
      .replace(/œ/g, 'oe')
      .replace(/Œ/g, 'Oe')
      .replace(/[«»“”]/g, '')
      .replace(/[’‘]/g, "'");

    s = s.replace(/(^|[\s(,])(?:½|1\/2)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)(?=$|[\s.,;/])/gi, '$1une demi-cuillère à soupe');
    s = s.replace(/(^|[\s(,])(?:¼|1\/4)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)(?=$|[\s.,;/])/gi, '$1un quart de cuillère à soupe');
    s = s.replace(/(^|[\s(,])(?:¾|3\/4)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)(?=$|[\s.,;/])/gi, '$1trois quarts de cuillère à soupe');
    s = s.replace(/\b(\d+)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)(?=$|[\s.,;/])/gi, (_, n) =>
      `${numToFrWord(n, true)} ${Number(n) > 1 ? 'cuillères' : 'cuillère'} à soupe`
    );
    s = s.replace(/\bc\.\s*à\s*s\.?(?=$|[\s.,;/])/gi, 'cuillère à soupe');

    s = s.replace(/(^|[\s(,])(?:½|1\/2)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)(?=$|[\s.,;/])/gi, '$1une demi-cuillère à thé');
    s = s.replace(/(^|[\s(,])(?:¼|1\/4)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)(?=$|[\s.,;/])/gi, '$1un quart de cuillère à thé');
    s = s.replace(/(^|[\s(,])(?:¾|3\/4)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)(?=$|[\s.,;/])/gi, '$1trois quarts de cuillère à thé');
    s = s.replace(/\b(\d+)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)(?=$|[\s.,;/])/gi, (_, n) =>
      `${numToFrWord(n, true)} ${Number(n) > 1 ? 'cuillères' : 'cuillère'} à thé`
    );
    s = s.replace(/\bc\.\s*à\s*t\.?(?=$|[\s.,;/])/gi, 'cuillère à thé');
    s = s.replace(/\bc\.\s*à\s*c\.?(?=$|[\s.,;/])/gi, 'cuillère à café');

    s = s.replace(/(\d+)\s*°\s*F\b/gi, '$1 degrés Fahrenheit');
    s = s.replace(/(\d+)\s*°\s*C\b/gi, '$1 degrés Celsius');
    s = s.replace(/(\d+)\s*°(?=$|[\s.,;/])/g, '$1 degrés');

    s = s
      .replace(/½|\b1\/2\b/g, 'une demie')
      .replace(/¼|\b1\/4\b/g, 'un quart')
      .replace(/¾|\b3\/4\b/g, 'trois quarts')
      .replace(/⅓|\b1\/3\b/g, 'un tiers')
      .replace(/⅔|\b2\/3\b/g, 'deux tiers');

    s = s.replace(/(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)/g, '$1 à $2');

    s = s.replace(/(\d+)\s*h\s*(\d+)\b/gi, (_, h, m) => `${numToFrWord(h, true)} ${Number(h) > 1 ? 'heures' : 'heure'} ${m}`);
    s = s.replace(/(\d+)\s*h(?=$|[\s.,;/])/gi, (_, h) => `${numToFrWord(h, true)} ${Number(h) > 1 ? 'heures' : 'heure'}`);
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*min\.?(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'minutes' : 'minute'}`
    );
    s = s.replace(/(\d+)\s*(?:sec\.?|s)(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(n) > 1 ? 'secondes' : 'seconde'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*ml(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'millilitres' : 'millilitre'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*cl(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'centilitres' : 'centilitre'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*kg(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'kilogrammes' : 'kilogramme'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*gr?\.?(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'grammes' : 'gramme'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*l(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'litres' : 'litre'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*oz\.?(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'onces' : 'once'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*lb\.?(?=$|[\s.,;/])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'livres' : 'livre'}`
    );

    return s
      .replace(/\benv\./gi, 'environ')
      .replace(/\bp\.\s*ex\./gi, 'par exemple')
      .replace(/\bpqt\.?/gi, 'paquet')
      .replace(/\s*\(([^)]+)\)\s*/g, ', $1, ')
      .replace(/,\s*,+/g, ',')
      .replace(/,\s*\./g, '.')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ---------- 5. Minuteries & jalons proactifs (Règle 6) ----------
  function extractTimerAndCheckpoints(stepText) {
    const n = norm(stepText);
    let durationSec = 0;
    let maxDurationSec = null;

    const hmMatch = n.match(/(\d+)\s*(?:h|heures?)(?:\s*(\d+)\s*(?:min|minutes?)?)?(?=$|[^a-z])/);
    if (hmMatch) {
      durationSec = (Number(hmMatch[1]) || 0) * 3600 + (Number(hmMatch[2]) || 0) * 60;
    } else {
      const minRange = n.match(/(\d+(?:[.,]\d+)?)\s*(?:a|-|–)\s*(\d+(?:[.,]\d+)?)\s*(?:min|minutes?)(?=$|[^a-z])/);
      if (minRange) {
        const a = Number(minRange[1].replace(',', '.'));
        const b = Number(minRange[2].replace(',', '.'));
        durationSec = Math.round(Math.min(a, b) * 60);
        maxDurationSec = Math.round(Math.max(a, b) * 60);
      } else {
        const minSingle = n.match(/(\d+(?:[.,]\d+)?)\s*(?:min|minutes?)(?=$|[^a-z])/);
        if (minSingle) {
          durationSec = Math.round(Number(minSingle[1].replace(',', '.')) * 60);
        } else {
          const secRange = n.match(/(\d+)\s*(?:a|-|–)\s*(\d+)\s*(?:s|sec|secondes?)(?=$|[^a-z])/);
          if (secRange) {
            durationSec = Math.min(Number(secRange[1]), Number(secRange[2]));
            maxDurationSec = Math.max(Number(secRange[1]), Number(secRange[2]));
          } else {
            const secSingle = n.match(/(\d+)\s*(?:s|sec|secondes?)(?=$|[^a-z])/);
            if (secSingle) durationSec = Number(secSingle[1]);
          }
        }
      }
    }

    if (!durationSec || durationSec < 15) {
      return { timer: null, checkpoints: [] };
    }

    let label = 'Minuterie';
    if (hasWord(n, 'four|rotir|griller|gratiner|plaque')) label = 'Four';
    else if (hasWord(n, 'mijoter|sauce|bouillon|soupe')) label = 'Mijoter';
    else if (hasWord(n, 'bouillir|ebullition|pates|riz|pommes? de terre')) label = 'Cuisson eau';
    else if (hasWord(n, 'reposer|repos')) label = 'Repos';
    else if (hasWord(n, 'poele|saisir|sauter|revenir|dorer')) label = 'Poêle';

    const timer = { durationSec, maxDurationSec, label };
    const checkpoints = [];
    const half = Math.round(durationSec / 2);

    const isProtein = hasWord(
      n,
      'poulet|boeuf|porc|saumon|poisson|morue|crevettes?|tofu|steak|escalope|poitrine|boulettes?|saucisses?|canard|dinde|agneau|jarrets?'
    );
    const wantsFlip = hasWord(n, 'retourner|retournant|virer|mi.?cuisson|chaque cote');
    const wantsStir = hasWord(
      n,
      'brasser|brassant|remuer|remuant|melanger|melangeant|occasionnellement|de temps en temps'
    );
    const wantsBaste = hasWord(n, 'arroser|badigeonner|napper');
    const wantsRest = hasWord(n, 'reposer|couvrir');
    const wantsHeatChange = hasWord(n, 'baisser le feu|reduire le feu|augmenter le feu|monter le feu|feu doux|feu vif');

    if (wantsFlip) {
      checkpoints.push({
        type: 'flip',
        offsetSec: half,
        message: 'Retourne / vire les aliments (mi-cuisson).',
        spokenMessage: 'C’est le moment de retourner ou virer les aliments à mi-cuisson.',
        critical: isProtein || durationSec >= 600,
      });
    } else if (
      wantsStir ||
      (durationSec >= 360 && hasWord(n, 'mijoter|riz|pates|sauce|poele|legumes|oignons|pommes? de terre'))
    ) {
      checkpoints.push({
        type: 'stir',
        offsetSec: half,
        message: 'Brasse ou remue pour une cuisson uniforme.',
        spokenMessage: 'Pense à brasser pour une cuisson uniforme.',
        critical: false,
      });
    }

    if (wantsBaste) {
      checkpoints.push({
        type: 'baste',
        offsetSec: half,
        message: 'Arrose ou badigeonne avec le jus de cuisson.',
        spokenMessage: 'Arrose les aliments avec le jus de cuisson.',
        critical: false,
      });
    }

    if (wantsHeatChange && durationSec >= 120) {
      checkpoints.push({
        type: 'heat',
        offsetSec: Math.min(60, Math.round(durationSec * 0.25)),
        message: 'Vérifie et ajuste l’intensité du feu.',
        spokenMessage: 'Vérifie et ajuste l’intensité du feu.',
        critical: false,
      });
    }

    if (wantsRest) {
      checkpoints.push({
        type: 'rest',
        offsetSec: durationSec,
        message: 'Fin du repos — prêt à trancher ou servir.',
        spokenMessage: 'Le temps de repos est terminé, c’est prêt.',
        critical: false,
      });
    } else if (durationSec >= 180) {
      checkpoints.push({
        type: 'check',
        offsetSec: Math.max(60, durationSec - 60),
        message: isProtein
          ? 'Vérifie la cuisson interne et la coloration (1 min restante).'
          : 'Vérifie la texture / coloration (1 min restante).',
        spokenMessage: isProtein
          ? 'Il reste une minute. Vérifie la cuisson interne et la coloration.'
          : 'Il reste une minute. Vérifie la texture et la coloration.',
        critical: isProtein,
      });
    }

    if (maxDurationSec || hasWord(n, 'retirer|saisir|dorer|griller')) {
      checkpoints.push({
        type: 'remove',
        offsetSec: durationSec,
        message: maxDurationSec
          ? `Temps minimum atteint — vérifie avant de prolonger jusqu’à ${Math.round(maxDurationSec / 60)} min.`
          : 'Temps écoulé — retire du feu ou du four.',
        spokenMessage: maxDurationSec
          ? `Le temps minimum est atteint. Vérifie la cuisson avant de prolonger jusqu’à ${Math.round(maxDurationSec / 60)} minutes.`
          : 'Le temps est écoulé, retire du feu ou du four.',
        critical: true,
      });
    }

    checkpoints.sort((a, b) => a.offsetSec - b.offsetSec);
    return { timer, checkpoints };
  }

  // ---------- 6. Classification & découpage intelligent (anti-27 miettes) ----------
  function stripTransitionLead(stepText) {
    return String(stepText || '')
      .replace(/^(?:pendant ce temps|entre[- ]temps|en attendant|parall[eè]lement|dans l['’]intervalle|pendant que [^.]{3,35})\s*,?\s+/i, '')
      .trim();
  }

  function classifyStep(stepText) {
    const cleaned = stripTransitionLead(stepText);
    const n = norm(cleaned).trim();
    const { timer } = extractTimerAndCheckpoints(cleaned);
    const duration = timer ? timer.durationSec : 0;

    if (
      hasWord(
        n,
        'prechauffer|prechauffez|prechauffe|allumer le four|allumez le four|porter.{0,22}ebullition|mettre.{0,14}eau.{0,14}bouillir'
      )
    ) {
      return { phase: 'mise_en_place', priority: 10, duration };
    }

    if (
      /^(?:servir|servez|sers|repartir|repartissez|repartis|garnir|garnissez|garnis|parsemer|parsemez|parseme|deguster|degustez|deguste|napper|nappez|nappe|rectifier|rectifiez|rectifie|presenter|presentez|dresser|dressez|dresse|laisser reposer|laissez reposer|laisse reposer|retirer du feu|retirez du feu|retire du feu)\b/i.test(
        n
      )
    ) {
      return { phase: 'finition', priority: 90, duration };
    }

    const startsHot = /^(?:cuire|cuisez|cuis|saisir|saisissez|saisis|sauter|sautez|saute|dorer|dorez|dore|griller|grillez|grille|rotir|rotissez|rotis|mijoter|mijotez|mijote|frire|bouillir|deglacer|deglacez|deglace|chauffer|chauffez|chauffe|faire chauffer|faites chauffer|faire cuire|faites cuire|faire revenir|faites revenir|faire fondre|faites fondre|faire sauter|faites sauter|enfourner|enfournez|enfourne|verser dans la poele|ajouter dans la poele)\b/i.test(
      n
    );

    const isPrepStart = /^(?:laver|lavez|lave|rincer|rincez|rince|egoutter|egouttez|egoutte|eponger|epongez|eponge|assecher|assechez|asseche|secher|sechez|seche|peler|pelez|pele|eplucher|epluchez|epluche|couper|coupez|coupe|trancher|tranchez|tranche|hacher|hachez|hache|emincer|emincez|emince|raper|rapez|rape|zester|zestez|zeste|presser|pressez|presse|mesurer|mesurez|mesure|ecraser|ecrasez|ecrase|broyer|broyez|tapisser|tapissez|tapisse|graisser|graissez|graisse|huiler la plaque|preparer|preparez|prepare|combiner|combinez|combine|fouetter|fouettez|fouette|melanger dans un (?:petit |grand )?bol|dans un (?:petit |grand )?bol|sur la planche|ouvrir|ouvrez|ouvre|defaire|defaites|defais|retirer les feuilles|effeuiller|enlever les graines|epépiner|epepin)\b/i.test(
      n
    );

    const hasInlineActiveCook = hasWord(
      n,
      'a la poele|dans la poele chaude|sur le feu|au four pendant|pendant \d+ min|laisser mijoter|faire dorer'
    );

    if (isPrepStart && !startsHot && !hasInlineActiveCook) {
      let priority = 30;
      if (hasWord(n, 'tapisser|graisser|huiler la plaque|ouvrir|laver|rincer|egoutter|eponger|assecher')) {
        priority = 20;
      } else if (hasWord(n, 'bol|fouetter|mesurer|combiner|melanger')) {
        priority = 40;
      }
      return { phase: 'mise_en_place', priority, duration };
    }

    // Seules les cuissons passives longues (four/rôtir/riz/eau) passent en tête de cuisson.
    // Toutes les autres étapes de cuisson gardent priority 65 (ordre origIdx préservé)
    // pour éviter d'inverser "chauffer l'huile" et "cuire le poulet 6 min".
    const isLongPassive =
      duration >= 900 &&
      hasWord(n, 'four|rotir|enfourner|bouillir|riz|pommes? de terre|patates|mijoter|pates|ebullition|plaque');
    if (isLongPassive) return { phase: 'cuisson', priority: 50, duration };

    return { phase: 'cuisson', priority: 65, duration };
  }

  function splitIntoAtomicSteps(text, mode = 'smart') {
    const raw = String(text || '').trim();
    if (!raw) return [];

    const SENTINEL = '\u0000';
    const safe = raw
      .replace(/\bc\.\s*à\s*s\./gi, `c${SENTINEL} à s${SENTINEL}`)
      .replace(/\bc\.\s*à\s*t\./gi, `c${SENTINEL} à t${SENTINEL}`)
      .replace(/\bc\.\s*à\s*c\./gi, `c${SENTINEL} à c${SENTINEL}`)
      .replace(/\benv\./gi, `env${SENTINEL}`)
      .replace(/\bp\.\s*ex\./gi, `p${SENTINEL} ex${SENTINEL}`)
      .replace(/\bno\./gi, `no${SENTINEL}`)
      .replace(/\bapprox\./gi, `approx${SENTINEL}`)
      .replace(/\bmin\./gi, `min${SENTINEL}`)
      .replace(/\bsec\./gi, `sec${SENTINEL}`);

    const restore = (s) =>
      s
        .replace(new RegExp(SENTINEL, 'g'), '.')
        .replace(/^[\s•\-*–\d.)]+(?=[A-Za-zÀ-ÖØ-Ý])/, '')
        .trim();

    const finalize = (arr) =>
      arr
        .map(restore)
        .filter(Boolean)
        .map((s) => {
          const cap = s.charAt(0).toUpperCase() + s.slice(1);
          return /[.!?…]$/.test(cap) ? cap : `${cap}.`;
        });

    if (mode === 'strict') {
      const rawChunks = [];
      safe.split(/\n+|\.\s+(?=[A-ZÀ-ÖØ-Ý])/).forEach((block) => {
        const semiParts = block.split(/;\s+/);
        const semiExpanded =
          semiParts.length > 1 && semiParts.every((p) => p.trim().length >= 12)
            ? semiParts
            : [block];

        semiExpanded.forEach((part) => {
          const conjParts = part.split(/\s+(?:puis|ensuite),?\s+/i);
          if (conjParts.length > 1 && conjParts.every((p) => p.trim().length >= 16)) {
            rawChunks.push(...conjParts);
          } else {
            rawChunks.push(part);
          }
        });
      });
      return finalize(rawChunks);
    }

    // Mode "smart" : garde les blocs cohérents regroupés (ne coupe ni sur ";" ni sur "puis/ensuite"),
    // et ne sépare que si le paragraphe change réellement de phase ou devient trop long.
    const out = [];
    safe.split(/\n+/).forEach((block) => {
      const sentences = block.split(/\.\s+(?=[A-ZÀ-ÖØ-Ý])/).map((s) => s.trim()).filter(Boolean);
      if (sentences.length <= 1) {
        out.push(block);
        return;
      }

      let current = sentences[0];
      let currentPhase = classifyStep(restore(current)).phase;

      for (let i = 1; i < sentences.length; i++) {
        const next = sentences[i];
        const nextClean = restore(next);
        const nextPhase = classifyStep(nextClean).phase;
        const isTransitionStart = /^(?:pendant ce temps|entre[- ]temps|en attendant|parall[eè]lement)\b/i.test(
          norm(nextClean)
        );
        const isPassiveStart = hasWord(norm(nextClean), 'prechauffer|prechauffez|porter.{0,20}ebullition');
        const shouldBreak =
          nextPhase !== currentPhase ||
          isTransitionStart ||
          isPassiveStart ||
          current.length + next.length > 220;

        if (shouldBreak) {
          out.push(current);
          current = next;
          currentPhase = nextPhase;
        } else {
          current = `${current}. ${next}`;
        }
      }
      out.push(current);
    });

    return finalize(out);
  }

  // ---------- 7. Répétition des quantités dans chaque phrase (Règle 4) ----------
  const INGREDIENT_STOP_WORDS = new Set([
    'sel', 'poivre', 'eau', 'huile', 'olive', 'vegetale', 'sucre', 'beurre',
    'pour', 'avec', 'sans', 'frais', 'fraiche', 'moulu', 'moulue', 'rape',
    'hache', 'coupe', 'doux', 'douce', 'fort', 'forte', 'grand', 'petit',
    'gros', 'grosse', 'moyen', 'moyenne', 'rouge', 'vert', 'verte', 'blanc',
    'blanche', 'noir', 'noire', 'jaune', 'brun', 'brune', 'sauce', 'melange',
    'epices', 'sachet', 'paquet', 'boite', 'conserve', 'tasse', 'pincee',
  ]);

  function formatQtyBadge(ing) {
    if (ing.qty === null || ing.qty === undefined || ing.qty === '') return null;
    const q = String(ing.qty).replace('.', ',');
    return ing.unit ? `${q} ${ing.unit}` : q;
  }

  function findOriginalEndIndex(origText, normNeedle, fromNormPos = 0) {
    const nOrig = norm(origText);
    const nIdx = nOrig.indexOf(normNeedle, fromNormPos);
    if (nIdx === -1) return -1;
    let cur = 0;
    let started = false;
    for (let i = 0; i < origText.length; i++) {
      const expandedLen = norm(origText[i]).length;
      if (!started && cur >= nIdx) started = true;
      cur += expandedLen;
      if (started && cur >= nIdx + normNeedle.length) return i + 1;
    }
    return -1;
  }

  function injectQuantitiesIntoStep(stepText, ingredients, stepGroup = null, mutateText = true) {
    let text = stepText;
    const mentioned = [];

    const orderedIngredients = [...(ingredients || [])].sort((a, b) => {
      const aMatch = stepGroup && a.group === stepGroup ? 0 : a.group ? 2 : 1;
      const bMatch = stepGroup && b.group === stepGroup ? 0 : b.group ? 2 : 1;
      return aMatch - bMatch;
    });

    const usedWords = new Set();

    for (const ing of orderedIngredients) {
      const badge = formatQtyBadge(ing);
      if (!badge) continue;

      const words = buildNormalizedHint(ing.name)
        .split(' ')
        .filter((w) => w.length >= 3 && !INGREDIENT_STOP_WORDS.has(w));
      if (!words.length) continue;

      const coreWord = words[0];
      if (usedWords.has(coreWord)) continue;

      const stem = coreWord.length >= 6 ? coreWord.slice(0, -1) : coreWord;
      const nStep = norm(text);
      const re = new RegExp(`(?:^|[^a-z0-9])(${stem}[a-z0-9]{0,3})(?=$|[^a-z0-9])`, 'i');
      const m = nStep.match(re);
      if (!m) continue;

      const matchPos = nStep.indexOf(m[1], m.index);
      const before = nStep.slice(Math.max(0, matchPos - 26), matchPos);
      const after = nStep.slice(matchPos + m[1].length, matchPos + m[1].length + 22);

      if (/(?:\d|[½¼¾⅓⅔]|un quart|une demi|trois quarts)/.test(before) || /^\s*\(\s*\d/.test(after)) {
        mentioned.push(`${badge} ${ing.name}`);
        usedWords.add(coreWord);
        continue;
      }

      if (mutateText && !text.includes(`(${badge})`)) {
        const endIdx = findOriginalEndIndex(text, m[1], Math.max(0, matchPos - 2));
        if (endIdx !== -1) {
          text = `${text.slice(0, endIdx)} (${badge})${text.slice(endIdx)}`;
          mentioned.push(`${badge} ${ing.name}`);
          usedWords.add(coreWord);
        }
      } else {
        mentioned.push(`${badge} ${ing.name}`);
        usedWords.add(coreWord);
      }
    }

    return { text, quantitiesMentioned: [...new Set(mentioned)] };
  }

  // ---------- 8. Extraction intelligente de pages web / copier-coller complets ----------
  const COMMON_SINGLE_INGS = new Set([
    'sel', 'poivre', 'eau', 'huile', 'sucre', 'beurre', 'farine', 'oeuf', 'oeufs',
    'lait', 'creme', 'oignon', 'oignons', 'ail', 'citron', 'lime', 'vinaigre',
  ]);

  function parseDurationMinutes(rawStr) {
    const n = norm(stripBullet(rawStr));
    if (!n) return null;
    const hm = n.match(/(\d+)\s*(?:h|heures?)(?:\s*(\d+)\s*(?:min|minutes?)?)?(?=$|[^a-z])/);
    if (hm) return Number(hm[1]) * 60 + (hm[2] ? Number(hm[2]) : 0);
    const min = n.match(/(\d+)\s*(?:min|minutes?)(?=$|[^a-z])/);
    if (min) return Number(min[1]);
    return null;
  }

  function isIngredientsHeading(line) {
    const n = norm(stripBullet(line)).replace(/:$/, '').trim();
    return /^(?:ingredients?|vous aurez besoin|ce qu'il vous faut|liste d'ingredients)$/.test(n);
  }

  function isPrepHeading(line, nextLine) {
    const n = norm(stripBullet(line)).replace(/:$/, '').trim();
    if (!/^(?:etapes?|preparation|instructions?|directives?|methode|recette|marche a suivre)$/.test(n)) {
      return false;
    }
    if (nextLine && /^\d+\s*(?:h|heures?|min|minutes?)/i.test(norm(stripBullet(nextLine)))) {
      if (parseDurationMinutes(nextLine) !== null && stripBullet(nextLine).length <= 20) {
        return false;
      }
    }
    return true;
  }

  function isRecipeStopLine(line) {
    const n = norm(stripBullet(line));
    return /^(?:une question au sujet|vous avez besoin d'aide|ajouter a ma liste|ajouter a mon menu|ajouter a mes recettes|passer en mode cuisine|note de l'equipe|note personnelle|creer une note|en cours de lecture|commentaires?$|evaluer cette recette|vous aimerez aussi|afficher les commentaires|votre message pour l'assistant|poser une question|a propos$|mon ricardo$|service a la clientele$|infolettre$|offres par textos|©|tous droits reserves|politique de confidentialite|conditions generales|rechercher avec l'ia)/.test(
      n
    );
  }

  function isGluedNavLine(line) {
    const s = stripBullet(line);
    if (!s) return false;
    const n = norm(s);
    if (/^[a-z]{2,14}(?:[A-Z][a-zà-öø-ÿ]+){2,}/.test(s) && s.length > 26 && s.split(/\s+/).length <= 3) {
      return true;
    }
    if (/^(?:en|fr)[a-z]{2,12}$/i.test(s)) return true;
    if (/^(?:recettes|boutique|restaurant|abonnements|themes|chroniques|videos|mode cuisine|a propos|mon ricardo)$/.test(n)) {
      return true;
    }
    return false;
  }

  function looksLikeIngredientLine(rawLine) {
    const s = stripBullet(rawLine);
    if (!s || s.length > 165) return false;
    const n = norm(s);
    if (/^(?:sel|poivre|sel et poivre|huile d'olive|eau|sucre|beurre)(?:\s+au gout)?$/i.test(n)) {
      return true;
    }
    if (
      /^\d+\s*(?:h|heures?|min|minutes?|sec|secondes?|\$|%|ans?)\b/i.test(n) &&
      !/(?:ml|cl|kg|oz|lb|tasse|c\.|boite|conserve|sachet|paquet)/i.test(n)
    ) {
      return false;
    }
    if (/^\d+\s*(?:ans?|commentaires?|portions?|calories?)/i.test(n)) return false;
    if (/^\d+[.):]\s+[a-z].{28,}/i.test(n)) return false;
    if (/^(?:(?:\d+(?:[.,]\d+)?\s+)?(?:\d+\s*\/\s*\d+|[½¼¾⅓⅔⅛⅜⅝⅞]|\d+(?:[.,]\d+)?))\s+[a-z]/i.test(n)) {
      return true;
    }
    if (/\b(?:au gout|selon le gout|facultatif|pincee)\b/i.test(n)) return true;
    return false;
  }

  function findNextContentLine(lines, startIdx) {
    for (let i = startIdx; i < lines.length; i++) {
      const cleaned = stripBullet(lines[i]);
      if (cleaned) return cleaned;
    }
    return '';
  }

  function isSubgroupHeader(rawLine, nextLine, inSteps = false) {
    const stripped = stripBullet(rawLine);
    const clean = stripped.replace(/:$/, '').trim();
    if (!clean || clean.length < 2 || clean.length > 52) return false;
    if (/[0-9½¼¾⅓⅔⅛⅜⅝⅞]/.test(clean)) return false;
    if (clean.includes(',') || clean.includes('(') || /[.!?]$/.test(clean)) return false;
    const words = clean.split(/\s+/);
    if (words.length > 5) return false;
    const n = norm(clean);
    if (COMMON_SINGLE_INGS.has(n) || /\b(?:au gout|selon le gout|facultatif|sel et poivre)\b/.test(n)) {
      return false;
    }
    if (stripped.endsWith(':')) return true;
    if (inSteps) {
      const startsWithAction = /^(?:prechauffer|placer|dans|porter|ecumer|retirer|desosser|au |a |cuire|passer|remettre|ajouter|poursuivre|rectifier|servir|melanger|hacher|couper|entre-temps|laisser|faire|chauffer|saisir|verser|egoutter|rincer|laver|fouetter|incorporer)/.test(
        n
      );
      if (startsWithAction) return false;
      return Boolean(nextLine && nextLine.length >= 25);
    }
    return Boolean(nextLine && looksLikeIngredientLine(nextLine));
  }

  function isCleanTitleCandidate(line) {
    const s = stripBullet(line);
    if (!s || s.length < 4 || s.length > 110) return false;
    if (isGluedNavLine(line) || isRecipeStopLine(line)) return false;
    if (isIngredientsHeading(line) || isPrepHeading(line, null)) return false;
    const n = norm(s);
    if (/^\(\d+\)$/.test(s)) return false;
    if (/^(?:portions?|preparation|cuisson|attente|prix par portion|se congele|oui|non|voir la video|sans noix|sans lactose|sans produits laitiers)/.test(n)) {
      return false;
    }
    if (/^\d+\s*(?:h|heures?|min|minutes?)/.test(n)) return false;
    if (/\d/.test(s) && looksLikeIngredientLine(s)) return false;
    if (/[.!?]$/.test(s) && s.length > 55) return false;
    return true;
  }

  function extractPageMetadata(lines, fallbackRef) {
    let servings = null;
    let prepTimeMin = null;
    let cookTimeMin = null;
    let sourceRef = fallbackRef || null;

    for (let i = 0; i < lines.length; i++) {
      const clean = stripBullet(lines[i]);
      if (!clean) continue;
      const n = norm(clean);
      const next = findNextContentLine(lines, i + 1);

      if (!sourceRef) {
        const refM = clean.match(/paru dans le\s+(.{6,80})/i);
        if (refM) sourceRef = refM[1].trim();
      }

      if (servings === null) {
        const sInline =
          n.match(/^(?:portions?|pour|rendement)\s*:?\s*(\d{1,3})\b/) ||
          n.match(/^(\d{1,3})\s*portions?$/);
        if (sInline) servings = Number(sInline[1]);
        else if (/^(?:portions?|rendement):?$/.test(n) && /^\d{1,3}$/.test(next)) {
          servings = Number(next);
        }
      }

      if (prepTimeMin === null) {
        const pInline = n.match(/^(?:preparation|prep\.?)\s*:?\s*(.+)$/);
        if (pInline) {
          const d = parseDurationMinutes(pInline[1]);
          if (d !== null) prepTimeMin = d;
        } else if (/^(?:preparation|prep\.?):?$/.test(n)) {
          const d = parseDurationMinutes(next);
          if (d !== null && next.length <= 24) prepTimeMin = d;
        }
      }

      if (cookTimeMin === null) {
        const cInline = n.match(/^(?:cuisson|cook)\s*:?\s*(.+)$/);
        if (cInline) {
          const d = parseDurationMinutes(cInline[1]);
          if (d !== null) cookTimeMin = d;
        } else if (/^(?:cuisson|cook):?$/.test(n)) {
          const d = parseDurationMinutes(next);
          if (d !== null && next.length <= 24) cookTimeMin = d;
        }
      }
    }

    return { servings, prepTimeMin, cookTimeMin, sourceRef };
  }

  function findBestRecipeBlock(lines) {
    const candidates = [];

    for (let i = 0; i < lines.length; i++) {
      if (!isIngredientsHeading(lines[i])) continue;
      const startsWithBullet = /^[\s•\-*–·▪▫]+/.test(lines[i]);

      let prepIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (isIngredientsHeading(lines[j])) break;
        const nextAfterJ = findNextContentLine(lines, j + 1);
        if (isPrepHeading(lines[j], nextAfterJ)) {
          prepIdx = j;
          break;
        }
      }
      if (prepIdx === -1) continue;

      const ingSlice = [];
      let realIngCount = 0;
      let noiseCount = 0;
      for (let k = i + 1; k < prepIdx; k++) {
        const raw = lines[k];
        const clean = stripBullet(raw);
        if (!clean) continue;
        if (isRecipeStopLine(raw)) break;
        if (isGluedNavLine(raw)) {
          noiseCount++;
          continue;
        }
        if (looksLikeIngredientLine(raw)) realIngCount++;
        ingSlice.push(raw);
      }

      if (realIngCount === 0) continue;

      const stepSlice = [];
      let stepSentenceCount = 0;
      for (let k = prepIdx + 1; k < lines.length; k++) {
        const raw = lines[k];
        const clean = stripBullet(raw);
        if (!clean) continue;
        if (isRecipeStopLine(raw) || isIngredientsHeading(raw) || /^mode cuisine$/i.test(norm(clean))) {
          break;
        }
        if (clean.length >= 25) stepSentenceCount++;
        stepSlice.push(raw);
      }

      const prev1 = i > 0 ? stripBullet(lines[i - 1]) : '';
      const prev2 = i > 1 ? stripBullet(lines[i - 2]) : '';
      const hasModeCuisine = /^mode cuisine$/i.test(norm(prev1)) || /^mode cuisine$/i.test(norm(prev2));
      const hasTitleDirectlyAbove = isCleanTitleCandidate(prev1);

      const score =
        realIngCount * 4 +
        stepSentenceCount * 3 -
        noiseCount * 5 +
        (startsWithBullet ? -15 : 10) +
        (hasModeCuisine ? 18 : 0) +
        (hasTitleDirectlyAbove ? 8 : 0);

      candidates.push({ ingIdx: i, prepIdx, ingSlice, stepSlice, score });
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0];
  }

  function resolveTitle(lines, bestBlock, explicitTitle) {
    if (explicitTitle) return explicitTitle;

    if (bestBlock) {
      for (let i = bestBlock.ingIdx - 1; i >= Math.max(0, bestBlock.ingIdx - 3); i--) {
        if (isCleanTitleCandidate(lines[i])) return stripBullet(lines[i]);
      }
    }

    for (let i = 0; i < lines.length; i++) {
      if (/^(?:evaluer cette recette|\(\d+\))$/.test(norm(stripBullet(lines[i])))) {
        for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
          if (isCleanTitleCandidate(lines[j])) return stripBullet(lines[j]);
        }
      }
    }

    for (let i = 0; i < Math.min(lines.length, 15); i++) {
      if (isCleanTitleCandidate(lines[i])) return stripBullet(lines[i]);
    }
    return null;
  }

  function parseIngredientSlice(rawSlice) {
    const out = [];
    let currentGroup = null;
    for (let i = 0; i < rawSlice.length; i++) {
      const clean = stripBullet(rawSlice[i]);
      if (!clean) continue;
      const next = findNextContentLine(rawSlice, i + 1);
      if (isSubgroupHeader(rawSlice[i], next, false)) {
        currentGroup = clean.replace(/:$/, '').trim();
        continue;
      }
      const parsed = parseIngredientLine(rawSlice[i], currentGroup);
      if (parsed) out.push(parsed);
    }
    return out;
  }

  function parseStepSlice(rawSlice) {
    const out = [];
    let currentGroup = null;
    for (let i = 0; i < rawSlice.length; i++) {
      const clean = stripBullet(rawSlice[i]).replace(/^(?:étape\s+)?\d+[.):]\s*/i, '').trim();
      if (!clean) continue;
      const next = findNextContentLine(rawSlice, i + 1);
      if (isSubgroupHeader(rawSlice[i], next, true)) {
        currentGroup = clean.replace(/:$/, '').trim();
        continue;
      }
      const st = {
        index: out.length + 1,
        text: clean,
        confidence: /\?\?|illisible/i.test(clean) ? 'to_verify' : 'confirmed',
        note: /\?\?|illisible/i.test(clean) ? 'Passage incertain à vérifier.' : null,
      };
      if (currentGroup) st.group = currentGroup;
      out.push(st);
    }
    return out;
  }

  function parseRawRecipeText(rawText, options = {}) {
    const sourceText = String(rawText || '').replace(/\r\n/g, '\n').trim();
    const lines = sourceText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => stripBullet(l).length > 0);

    const detectedBrand = options.sourceBrand || detectSourceBrand(sourceText);
    const meta = extractPageMetadata(lines, String(options.sourceRef || '').trim());
    const bestBlock = findBestRecipeBlock(lines);

    let ingredients = [];
    let steps = [];

    if (bestBlock) {
      ingredients = parseIngredientSlice(bestBlock.ingSlice);
      steps = parseStepSlice(bestBlock.stepSlice);
    } else {
      const rawIng = [];
      const rawStep = [];
      let inSteps = false;
      for (const line of lines) {
        if (isRecipeStopLine(line)) break;
        if (isGluedNavLine(line)) continue;
        const clean = stripBullet(line);
        if (!inSteps && looksLikeIngredientLine(line)) {
          rawIng.push(line);
        } else if (rawIng.length > 0 && clean.length >= 25) {
          inSteps = true;
          rawStep.push(line);
        }
      }
      ingredients = parseIngredientSlice(rawIng);
      steps = parseStepSlice(rawStep);
    }

    const title = resolveTitle(lines, bestBlock, options.title || null);

    const transcrite = {
      originType: 'transcrite',
      parentVersionId: null,
      reason: 'Transcription fidèle du texte source (version originale protégée).',
      title: title || 'Recette importée (à nommer)',
      servings: meta.servings,
      prepTimeMin: meta.prepTimeMin,
      cookTimeMin: meta.cookTimeMin,
      prepAhead: [],
      ingredients,
      steps,
      fieldConfidence: {
        title: title ? 'confirmed' : 'to_verify',
        servings: meta.servings !== null ? 'confirmed' : 'to_verify',
        prepTimeMin: meta.prepTimeMin !== null ? 'confirmed' : 'to_verify',
        cookTimeMin: meta.cookTimeMin !== null ? 'confirmed' : 'to_verify',
      },
    };

    const adaptee =
      options.autoProposeLogical === false ? null : decodeToLogicalVersion(transcrite, options);

    const cleanAllergenText = [
      transcrite.title,
      ...ingredients.map((i) => i.raw || i.name),
      ...steps.map((s) => s.text),
    ].join('\n');

    const allAllergens = [
      ...new Set([
        ...detectAllergens(cleanAllergenText),
        ...ingredients.flatMap((i) => i.allergens || []),
      ]),
    ];
    const hasMystery = ingredients.some((i) => i.isMysteryKit);

    return {
      sourceRef: meta.sourceRef,
      sourceBrand: detectedBrand,
      allergens: allAllergens,
      allergenWarning: hasMystery
        ? `${ALLERGEN_WARNING} Attention particulière aux sachets/mélanges reconstitués (Estimation IA).`
        : ALLERGEN_WARNING,
      transcrite,
      adaptee,
    };
  }

  // ---------- 9. Enrichissement sans re-hachage (protège la passe 2 IA) ----------
  function normalizeIngredientsList(rawIngredients) {
    return (rawIngredients || []).map((ing) => {
      const parsed = ing.raw ? parseIngredientLine(ing.raw, ing.group || null) : null;
      const mystery = ing.isMysteryKit
        ? {
            isMysteryKit: true,
            suggestedSubstitute: ing.suggestedSubstitute || parsed?.suggestedSubstitute || null,
            extraAllergens: parsed?.allergens || [],
          }
        : detectMysteryKit(ing.raw || ing.name || '');

      const allergens = [
        ...new Set([
          ...(Array.isArray(ing.allergens) ? ing.allergens : []),
          ...detectAllergens(ing.raw || ing.name || ''),
          ...(mystery.extraAllergens || []),
        ]),
      ];

      let confidence = ing.confidence || 'to_verify';
      if (mystery.isMysteryKit) confidence = 'ai_estimate';

      const out = {
        raw: String(ing.raw || ing.name || '').trim(),
        qty: ing.qty === undefined ? null : ing.qty,
        unit: ing.unit || null,
        name: String(ing.name || ing.raw || '').trim(),
        prep: ing.prep || null,
        normalizedHint: ing.normalizedHint || buildNormalizedHint(ing.name || ing.raw || ''),
        isCommercialPack: Boolean(
          ing.isCommercialPack || mystery.isMysteryKit || parsed?.isCommercialPack
        ),
        isMysteryKit: Boolean(mystery.isMysteryKit),
        suggestedSubstitute: ing.suggestedSubstitute || mystery.suggestedSubstitute || null,
        allergens,
        confidence,
        note:
          ing.note ||
          (mystery.isMysteryKit
            ? 'Équivalent maison québécois estimé — vérifie les allergènes du sachet d’origine.'
            : null),
      };
      if (ing.altMeasure || parsed?.altMeasure) out.altMeasure = ing.altMeasure || parsed.altMeasure;
      if (ing.group) out.group = ing.group;
      return out;
    });
  }

  function enrichLogicalVersion(adapteeVersion, options = {}) {
    const ingredients = normalizeIngredientsList(adapteeVersion.ingredients);
    const steps = (adapteeVersion.steps || []).map((st, idx) => {
      const text = String(st.text || '').trim();
      const phase = VALID_PHASES.has(st.phase) ? st.phase : classifyStep(text).phase;
      const computedQty = injectQuantitiesIntoStep(text, ingredients, st.group || null, false);
      const fallbackTiming = extractTimerAndCheckpoints(text);
      const out = {
        index: idx + 1,
        phase,
        text,
        spokenText: st.spokenText ? String(st.spokenText).trim() : toSpokenTextFrCA(text),
        quantitiesMentioned:
          Array.isArray(st.quantitiesMentioned) && st.quantitiesMentioned.length > 0
            ? st.quantitiesMentioned
            : computedQty.quantitiesMentioned,
        timer: st.timer !== undefined ? st.timer : fallbackTiming.timer,
        checkpoints:
          Array.isArray(st.checkpoints) && st.checkpoints.length > 0
            ? st.checkpoints
            : fallbackTiming.checkpoints,
        confidence: st.confidence || 'confirmed',
        note: st.note || null,
      };
      if (st.group) out.group = st.group;
      return out;
    });

    const fc = adapteeVersion.fieldConfidence || {};
    return {
      ...adapteeVersion,
      originType: 'adaptee',
      parentVersionId: adapteeVersion.parentVersionId || null,
      aiStructured: true,
      reason: options.reason || adapteeVersion.reason || 'Version adaptée structurée (préservée sans re-découpage).',
      title: String(adapteeVersion.title || 'Recette sans titre').trim(),
      servings: adapteeVersion.servings === undefined ? null : adapteeVersion.servings,
      prepTimeMin: adapteeVersion.prepTimeMin === undefined ? null : adapteeVersion.prepTimeMin,
      cookTimeMin: adapteeVersion.cookTimeMin === undefined ? null : adapteeVersion.cookTimeMin,
      prepAhead: Array.isArray(adapteeVersion.prepAhead) ? adapteeVersion.prepAhead : [],
      ingredients,
      steps,
      fieldConfidence: {
        title: fc.title || 'to_verify',
        servings: fc.servings || 'to_verify',
        prepTimeMin: fc.prepTimeMin || 'to_verify',
        cookTimeMin: fc.cookTimeMin || 'to_verify',
      },
    };
  }

  // ---------- 10. Décodeur logique : "transcrite" -> version fille "adaptee" ----------
  function decodeToLogicalVersion(transcriteVersion, options = {}) {
    if (!transcriteVersion || typeof transcriteVersion !== 'object') {
      throw new Error('Version transcrite invalide.');
    }

    const alreadyStructured =
      transcriteVersion.aiStructured === true ||
      (transcriteVersion.originType === 'adaptee' &&
        Array.isArray(transcriteVersion.steps) &&
        transcriteVersion.steps.length > 0 &&
        transcriteVersion.steps.every((s) => VALID_PHASES.has(s.phase)));

    if (alreadyStructured && options.forceResplit !== true) {
      return enrichLogicalVersion(transcriteVersion, options);
    }

    const ingredients = normalizeIngredientsList(transcriteVersion.ingredients);
    const expanded = [];
    const splitMode = options.splitMode || 'smart';

    (transcriteVersion.steps || []).forEach((st, origIdx) => {
      const atoms = splitIntoAtomicSteps(st.text || '', splitMode);
      atoms.forEach((atomText, subIdx) => {
        const cls = classifyStep(atomText);
        let finalText = atomText;
        if (cls.phase === 'mise_en_place') {
          const stripped = stripTransitionLead(atomText);
          if (stripped) {
            finalText = stripped.charAt(0).toUpperCase() + stripped.slice(1);
          }
        }
        expanded.push({
          origIdx,
          subIdx,
          group: st.group || null,
          phase: cls.phase,
          priority: cls.priority,
          duration: cls.duration,
          rawText: finalText,
          confidence:
            st.confidence === 'to_verify'
              ? 'to_verify'
              : st.confidence === 'ai_estimate'
              ? 'ai_estimate'
              : 'confirmed',
          note: st.note || null,
        });
      });
    });

    expanded.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.priority === 50 && b.duration !== a.duration) return b.duration - a.duration;
      if (a.origIdx !== b.origIdx) return a.origIdx - b.origIdx;
      return a.subIdx - b.subIdx;
    });

    const steps = expanded.map((item, idx) => {
      const withQty = injectQuantitiesIntoStep(item.rawText, ingredients, item.group, true);
      const { timer, checkpoints } = extractTimerAndCheckpoints(withQty.text);
      const spokenText = toSpokenTextFrCA(withQty.text);

      let note = item.note;
      const next = expanded[idx + 1];
      if (!note && item.phase === 'cuisson' && item.duration >= 600 && next && next.phase === 'cuisson') {
        note = 'Temps mort utile : enchaîne avec l’étape suivante pendant la cuisson.';
      }

      const out = {
        index: idx + 1,
        phase: item.phase,
        text: withQty.text,
        spokenText,
        quantitiesMentioned: withQty.quantitiesMentioned,
        timer,
        checkpoints,
        confidence: item.confidence,
        note: note || null,
      };
      if (item.group) out.group = item.group;
      return out;
    });

    const prepAhead = [];
    for (const ing of ingredients) {
      if (ing.prep && /hach|eminc|coupe|rape|cube|quartier/i.test(norm(ing.prep))) {
        prepAhead.push(`Préparer à l’avance : ${ing.name} (${ing.prep}).`);
      }
      if (ing.isMysteryKit && ing.suggestedSubstitute) {
        prepAhead.push(`Pré-mesurer le mélange maison pour « ${ing.name} » (Estimation IA).`);
      }
    }
    const hasMarinade = (transcriteVersion.steps || []).some((s) => /marin/i.test(norm(s.text)));
    if (hasMarinade) prepAhead.push('Faire mariner la veille au frigo pour gagner du temps le jour même.');

    const fc = transcriteVersion.fieldConfidence || {};

    return {
      originType: 'adaptee',
      parentVersionId: transcriteVersion.id || null,
      reason:
        options.reason ||
        'Décodage logique hors ligne v2.1 (étapes regroupées, mise en place en tête, ordre cuisson sécurisé, quantités répétées, kits estimés, minuteries/jalons, voix fr-CA).',
      title: String(transcriteVersion.title || 'Recette sans titre').trim(),
      servings: transcriteVersion.servings === undefined ? null : transcriteVersion.servings,
      prepTimeMin: transcriteVersion.prepTimeMin === undefined ? null : transcriteVersion.prepTimeMin,
      cookTimeMin: transcriteVersion.cookTimeMin === undefined ? null : transcriteVersion.cookTimeMin,
      prepAhead: [...new Set(prepAhead)].slice(0, 8),
      ingredients,
      steps,
      fieldConfidence: {
        title: fc.title || 'to_verify',
        servings: fc.servings || 'to_verify',
        prepTimeMin: fc.prepTimeMin || 'to_verify',
        cookTimeMin: fc.cookTimeMin || 'to_verify',
      },
    };
  }

  window.CuisineDecoder = {
    VERSION,
    ALLERGEN_WARNING,
    detectAllergens,
    detectMysteryKit,
    detectSourceBrand,
    parseIngredientLine,
    parseRawRecipeText,
    enrichLogicalVersion,
    decodeToLogicalVersion,
    toSpokenTextFrCA,
    extractTimerAndCheckpoints,
    splitIntoAtomicSteps,
  };
})();
