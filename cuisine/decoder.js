/* Cuisine Intelligente — Décodeur logique hors ligne (HelloFresh / Goodfood / Cook it)
 * Respecte les 7 règles du décodeur, la protection de "transcrite",
 * fieldConfidence et les alertes allergènes sans garantie d'absence.
 */
(function () {
  'use strict';

  const ALLERGEN_WARNING =
    'Détection indicative uniquement — aucune garantie d’absence d’allergènes ou de traces croisées. Vérifie toujours les emballages.';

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

  const UNIT_DEFS = [
    { re: /^(?:c\.\s*à\s*soupe|c\.\s*à\s*s\.?|cuillères?\s*à\s*soupe|cs)\b/i, unit: 'c. à soupe' },
    { re: /^(?:c\.\s*à\s*thé|c\.\s*à\s*t\.?|cuillères?\s*à\s*thé|ct)\b/i, unit: 'c. à thé' },
    { re: /^(?:c\.\s*à\s*café|cuillères?\s*à\s*café)\b/i, unit: 'c. à café' },
    { re: /^(?:tasses?|ts)\b/i, unit: 'tasse' },
    { re: /^(?:ml|mL|millilitres?)(?=$|[\s.,'])/, unit: 'ml' },
    { re: /^(?:cl|centilitres?)(?=$|[\s.,'])/i, unit: 'cl' },
    { re: /^(?:L|l|litres?)(?=$|[\s.,'])/, unit: 'L' },
    { re: /^(?:kg|kilogrammes?)(?=$|[\s.,'])/i, unit: 'kg' },
    { re: /^(?:g|gr|grammes?)(?=$|[\s.,'])/i, unit: 'g' },
    { re: /^(?:oz|onces?)(?=$|[\s.,'])/i, unit: 'oz' },
    { re: /^(?:lb|livres?)(?=$|[\s.,'])/i, unit: 'lb' },
    { re: /^(?:gousses?)\b/i, unit: 'gousse' },
    { re: /^(?:bo[iî]tes?)\b/i, unit: 'boîte' },
    { re: /^(?:conserves?)\b/i, unit: 'conserve' },
    { re: /^(?:sachets?)\b/i, unit: 'sachet' },
    { re: /^(?:paquets?|pqts?)\b/i, unit: 'paquet' },
    { re: /^(?:bocaux|bocal|pots?)\b/i, unit: 'bocal' },
    { re: /^(?:bouteilles?)\b/i, unit: 'bouteille' },
    { re: /^(?:bottes?)\b/i, unit: 'botte' },
    { re: /^(?:tranches?)\b/i, unit: 'tranche' },
    { re: /^(?:morceaux?)\b/i, unit: 'morceau' },
    { re: /^(?:pincées?)\b/i, unit: 'pincée' },
    { re: /^(?:branches?|brins?)\b/i, unit: 'branche' },
    { re: /^(?:cubes?)\b/i, unit: 'cube' },
    { re: /^(?:poitrines?)\b/i, unit: 'poitrine' },
    { re: /^(?:filets?)\b/i, unit: 'filet' },
    { re: /^(?:unités?)\b/i, unit: 'unité' },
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

  function parseIngredientLine(rawLine) {
    const cleaned = String(rawLine || '')
      .replace(/^[\s•\-*–·▪▫]+/, '')
      .trim();
    if (!cleaned) return null;

    let qty = null;
    let unit = null;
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

    rest = rest.replace(/^(?:de\s+|du\s+|des\s+|d['’]\s*)/i, '').trim();

    let name = rest;
    let prep = null;
    const commaIdx = rest.indexOf(',');
    if (commaIdx > 0) {
      name = rest.slice(0, commaIdx).trim();
      prep = rest.slice(commaIdx + 1).trim() || null;
    }

    const isToTaste = /\b(?:au gout|selon le gout|au besoin|facultatif)\b/i.test(norm(cleaned));
    const hasUncertainMarker = /(?:\?\?|illisible|\[|\benv\.?\b|\benviron\b)/i.test(norm(cleaned));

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

    return {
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

    s = s.replace(/\b(½|1\/2)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)\b/gi, 'une demi-cuillère à soupe');
    s = s.replace(/\b(¼|1\/4)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)\b/gi, 'un quart de cuillère à soupe');
    s = s.replace(/\b(¾|3\/4)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)\b/gi, 'trois quarts de cuillère à soupe');
    s = s.replace(/\b(\d+)\s*(?:c\.\s*à\s*s\.?|c\.\s*à\s*soupe|cuillères?\s*à\s*soupe)\b/gi, (_, n) =>
      `${numToFrWord(n, true)} ${Number(n) > 1 ? 'cuillères' : 'cuillère'} à soupe`
    );
    s = s.replace(/\bc\.\s*à\s*s\.?\b/gi, 'cuillère à soupe');

    s = s.replace(/\b(½|1\/2)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)\b/gi, 'une demi-cuillère à thé');
    s = s.replace(/\b(¼|1\/4)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)\b/gi, 'un quart de cuillère à thé');
    s = s.replace(/\b(¾|3\/4)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)\b/gi, 'trois quarts de cuillère à thé');
    s = s.replace(/\b(\d+)\s*(?:c\.\s*à\s*t\.?|c\.\s*à\s*thé|cuillères?\s*à\s*thé)\b/gi, (_, n) =>
      `${numToFrWord(n, true)} ${Number(n) > 1 ? 'cuillères' : 'cuillère'} à thé`
    );
    s = s.replace(/\bc\.\s*à\s*t\.?\b/gi, 'cuillère à thé');
    s = s.replace(/\bc\.\s*à\s*c\.?\b/gi, 'cuillère à café');

    s = s.replace(/(\d+)\s*°\s*F\b/gi, '$1 degrés Fahrenheit');
    s = s.replace(/(\d+)\s*°\s*C\b/gi, '$1 degrés Celsius');
    s = s.replace(/(\d+)\s*°(?=$|[\s.,;])/g, '$1 degrés');

    s = s
      .replace(/½|\b1\/2\b/g, 'une demie')
      .replace(/¼|\b1\/4\b/g, 'un quart')
      .replace(/¾|\b3\/4\b/g, 'trois quarts')
      .replace(/⅓|\b1\/3\b/g, 'un tiers')
      .replace(/⅔|\b2\/3\b/g, 'deux tiers');

    s = s.replace(/(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)/g, '$1 à $2');

    s = s.replace(/(\d+)\s*h\s*(\d+)\b/gi, (_, h, m) => `${numToFrWord(h, true)} ${Number(h) > 1 ? 'heures' : 'heure'} ${m}`);
    s = s.replace(/(\d+)\s*h(?=$|[\s.,;])/gi, (_, h) => `${numToFrWord(h, true)} ${Number(h) > 1 ? 'heures' : 'heure'}`);
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*min\.?(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'minutes' : 'minute'}`
    );
    s = s.replace(/(\d+)\s*(?:sec\.?|s)(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(n) > 1 ? 'secondes' : 'seconde'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*ml(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'millilitres' : 'millilitre'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*cl(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'centilitres' : 'centilitre'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*kg(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'kilogrammes' : 'kilogramme'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*gr?\.?(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'grammes' : 'gramme'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*l(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'litres' : 'litre'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*oz\.?(?=$|[\s.,;])/gi, (_, n) =>
      `${n} ${Number(String(n).replace(',', '.')) > 1 ? 'onces' : 'once'}`
    );
    s = s.replace(/(\d+(?:[.,]\d+)?)\s*lb\.?(?=$|[\s.,;])/gi, (_, n) =>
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
      'poulet|boeuf|porc|saumon|poisson|morue|crevettes?|tofu|steak|escalope|poitrine|boulettes?|saucisses?|canard|dinde|agneau'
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

  // ---------- 6. Découpage en micro-étapes atomiques (Règle 3, sans lookbehind) ----------
  function splitIntoAtomicSteps(text) {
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

    return rawChunks
      .map((s) =>
        s
          .replace(new RegExp(SENTINEL, 'g'), '.')
          .replace(/^[\s•\-*–\d.)]+(?=[A-Za-zÀ-ÖØ-Ý])/, '')
          .trim()
      )
      .filter(Boolean)
      .map((s) => {
        const cap = s.charAt(0).toUpperCase() + s.slice(1);
        return /[.!?…]$/.test(cap) ? cap : `${cap}.`;
      });
  }

  // ---------- 7. Classification mise en place / chronologie (Règles 1 & 2) ----------
  function classifyStep(stepText) {
    const n = norm(stepText).trim();
    const { timer } = extractTimerAndCheckpoints(stepText);
    const duration = timer ? timer.durationSec : 0;

    if (
      hasWord(
        n,
        'prechauffer|prechauffez|allumer le four|porter.{0,20}ebullition|mettre.{0,12}eau.{0,12}bouillir'
      )
    ) {
      return { phase: 'mise_en_place', priority: 10, duration };
    }

    if (
      /^(?:servir|servez|repartir|repartissez|garnir|garnissez|parsemer|parsemez|deguster|degustez|napper|nappez|rectifier|rectifiez|presenter|presentez|laisser reposer|laissez reposer|retirer du feu|retirez du feu)\b/i.test(
        n
      )
    ) {
      return { phase: 'finition', priority: 90, duration };
    }

    const isPrepStart = /^(?:laver|lavez|rincer|rincez|egoutter|egouttez|eponger|epongez|assecher|assechez|secher|sechez|peler|pelez|eplucher|epluchez|couper|coupez|trancher|tranchez|hacher|hachez|emincer|emincez|raper|rapez|zester|zestez|presser|pressez|mesurer|mesurez|ecraser|ecrasez|broyer|tapisser|tapissez|graisser|graissez|huiler la plaque|preparer|preparez|combiner|combine|fouetter|fouettez|melanger dans un (?:petit |grand )?bol|dans un (?:petit |grand )?bol|ouvrir|ouvrez|defaire|defaites)\b/i.test(
      n
    );
    const isHotAction = hasWord(
      n,
      'cuire|cuisez|saisir|saisissez|sauter|sautez|dorer|dorez|griller|grillez|rotir|rotissez|mijoter|mijotez|frire|bouillir|deglacer|deglacez|chauffer|chauffez|faire fondre|faites fondre|enfourner|enfournez|a la poele|dans la poele|dans une casserole|sur la plaque chaude'
    );

    if (isPrepStart && !isHotAction) {
      let priority = 30;
      if (hasWord(n, 'tapisser|graisser|huiler la plaque|ouvrir|laver|rincer|egoutter|eponger|assecher')) {
        priority = 20;
      } else if (hasWord(n, 'bol|fouetter|mesurer|combiner|melanger')) {
        priority = 40;
      }
      return { phase: 'mise_en_place', priority, duration };
    }

    if (duration >= 900) return { phase: 'cuisson', priority: 50, duration };
    if (duration >= 600) return { phase: 'cuisson', priority: 55, duration };
    if (duration >= 180) return { phase: 'cuisson', priority: 65, duration };
    return { phase: 'cuisson', priority: 70, duration };
  }

  // ---------- 8. Répétition des quantités dans chaque phrase (Règle 4) ----------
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

  function injectQuantitiesIntoStep(stepText, ingredients) {
    let text = stepText;
    const mentioned = [];

    for (const ing of ingredients || []) {
      const badge = formatQtyBadge(ing);
      if (!badge) continue;

      const words = buildNormalizedHint(ing.name)
        .split(' ')
        .filter((w) => w.length >= 4 && !INGREDIENT_STOP_WORDS.has(w));
      if (!words.length) continue;

      const coreWord = words[0];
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
        continue;
      }

      if (!text.includes(`(${badge})`)) {
        const endIdx = findOriginalEndIndex(text, m[1], Math.max(0, matchPos - 2));
        if (endIdx !== -1) {
          text = `${text.slice(0, endIdx)} (${badge})${text.slice(endIdx)}`;
          mentioned.push(`${badge} ${ing.name}`);
        }
      }
    }

    return { text, quantitiesMentioned: [...new Set(mentioned)] };
  }

  // ---------- 9. Extraction texte brut -> version "transcrite" ----------
  function parseRawRecipeText(rawText, options = {}) {
    const sourceText = String(rawText || '').replace(/\r\n/g, '\n').trim();
    const lines = sourceText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const detectedBrand = options.sourceBrand || detectSourceBrand(sourceText);
    const sourceRef = String(options.sourceRef || '').trim() || null;

    let title = options.title || null;
    let servings = null;
    let prepTimeMin = null;
    let cookTimeMin = null;

    let section = 'header';
    const rawIngLines = [];
    const rawStepLines = [];

    for (const line of lines) {
      const n = norm(line);

      if (/^(?:ingredients?|vous aurez besoin|ce qu'il vous faut)\s*:?$/i.test(n)) {
        section = 'ingredients';
        continue;
      }
      if (/^(?:etapes?|preparation|instructions?|directives?|methode|recette)\s*:?$/i.test(n)) {
        section = 'steps';
        continue;
      }

      const servM =
        n.match(/(?:portions?|pour|rendement)\s*:?\s*(\d+)/i) || n.match(/^(\d+)\s*portions?$/i);
      if (servM && servings === null) {
        servings = Number(servM[1]);
        continue;
      }
      const prepM = n.match(/(?:preparation|prep\.?)\s*:?\s*(\d+)\s*min/i);
      if (prepM && prepTimeMin === null) {
        prepTimeMin = Number(prepM[1]);
        continue;
      }
      const cookM = n.match(/(?:cuisson|cook)\s*:?\s*(\d+)\s*min/i);
      if (cookM && cookTimeMin === null) {
        cookTimeMin = Number(cookM[1]);
        continue;
      }

      if (section === 'header') {
        if (!title && line.length >= 3 && line.length <= 120) {
          title = line.replace(/^#+\s*/, '').trim();
          continue;
        }
        if (/^[-•*–]/.test(line) || /^(?:\d+\s*\/\s*\d+|[½¼¾⅓⅔]|\d)/.test(line)) {
          section = 'ingredients';
        }
      }

      if (section === 'ingredients') {
        if (/^(?:etape\s+)?\d+[.):]\s+[a-z].{20,}/i.test(n)) {
          section = 'steps';
          rawStepLines.push(line.replace(/^(?:étape\s+)?\d+[.):]\s*/i, '').trim());
        } else {
          rawIngLines.push(line);
        }
      } else if (section === 'steps') {
        rawStepLines.push(line.replace(/^(?:étape\s+)?\d+[.):]\s*/i, '').trim());
      }
    }

    const ingredients = rawIngLines.map(parseIngredientLine).filter(Boolean);
    const steps = rawStepLines
      .map((txt, idx) => ({
        index: idx + 1,
        text: txt,
        confidence: /\?\?|illisible/i.test(txt) ? 'to_verify' : 'confirmed',
        note: /\?\?|illisible/i.test(txt) ? 'Passage incertain à vérifier.' : null,
      }))
      .filter((s) => s.text);

    const transcrite = {
      originType: 'transcrite',
      parentVersionId: null,
      reason: 'Transcription fidèle du texte source (version originale protégée).',
      title: title || 'Recette importée (à nommer)',
      servings,
      prepTimeMin,
      cookTimeMin,
      prepAhead: [],
      ingredients,
      steps,
      fieldConfidence: {
        title: title ? 'confirmed' : 'to_verify',
        servings: servings !== null ? 'confirmed' : 'to_verify',
        prepTimeMin: prepTimeMin !== null ? 'confirmed' : 'to_verify',
        cookTimeMin: cookTimeMin !== null ? 'confirmed' : 'to_verify',
      },
    };

    const adaptee =
      options.autoProposeLogical === false ? null : decodeToLogicalVersion(transcrite, options);

    const allAllergens = [
      ...new Set([
        ...detectAllergens(sourceText),
        ...ingredients.flatMap((i) => i.allergens || []),
      ]),
    ];
    const hasMystery = ingredients.some((i) => i.isMysteryKit);

    return {
      sourceRef,
      sourceBrand: detectedBrand,
      allergens: allAllergens,
      allergenWarning: hasMystery
        ? `${ALLERGEN_WARNING} Attention particulière aux sachets/mélanges reconstitués (Estimation IA).`
        : ALLERGEN_WARNING,
      transcrite,
      adaptee,
    };
  }

  // ---------- 10. Décodeur logique : "transcrite" -> version fille "adaptee" ----------
  function decodeToLogicalVersion(transcriteVersion, options = {}) {
    if (!transcriteVersion || typeof transcriteVersion !== 'object') {
      throw new Error('Version transcrite invalide.');
    }

    const ingredients = (transcriteVersion.ingredients || []).map((ing) => {
      const parsed = ing.raw ? parseIngredientLine(ing.raw) : null;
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

      return {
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
    });

    const expanded = [];
    (transcriteVersion.steps || []).forEach((st, origIdx) => {
      const atoms = splitIntoAtomicSteps(st.text || '');
      atoms.forEach((atomText) => {
        const cls = classifyStep(atomText);
        expanded.push({
          origIdx,
          phase: cls.phase,
          priority: cls.priority,
          duration: cls.duration,
          rawText: atomText,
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
      if (a.phase === 'cuisson' && b.phase === 'cuisson' && b.duration !== a.duration) {
        return b.duration - a.duration;
      }
      return a.origIdx - b.origIdx;
    });

    const steps = expanded.map((item, idx) => {
      const withQty = injectQuantitiesIntoStep(item.rawText, ingredients);
      const { timer, checkpoints } = extractTimerAndCheckpoints(withQty.text);
      const spokenText = toSpokenTextFrCA(withQty.text);

      let note = item.note;
      const next = expanded[idx + 1];
      if (!note && item.phase === 'cuisson' && item.duration >= 600 && next && next.phase === 'cuisson') {
        note = 'Temps mort utile : enchaîne avec l’étape suivante pendant la cuisson.';
      }

      return {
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
        'Décodage logique hors ligne (7 règles : mise en place, chronologie, micro-étapes, quantités répétées, kits mystères estimés, minuteries/jalons, voix fr-CA).',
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
    ALLERGEN_WARNING,
    detectAllergens,
    detectMysteryKit,
    detectSourceBrand,
    parseIngredientLine,
    parseRawRecipeText,
    decodeToLogicalVersion,
    toSpokenTextFrCA,
    extractTimerAndCheckpoints,
    splitIntoAtomicSteps,
  };
})();
