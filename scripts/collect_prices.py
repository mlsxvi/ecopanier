import json
import os
import re
from datetime import datetime, timezone
import requests

FLIPP_SEARCH_URL = "https://backflipp.wishabi.com/flipp/items/search"
WATCHLIST_PATH = "watchlist.json"
PRICES_PATH = "prices.json"


def load_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def normalize_postal_code(code):
    c = re.sub(r"\s+", "", (code or "").strip().upper())
    if len(c) == 3:
        # Flipp refuse les codes à 3 caractères (HTTP 422)
        c = c + "1A1"
    return c or "J4H1A1"


def match_banner(merchant_name, allowed_banners):
    if not merchant_name:
        return None
    m = merchant_name.strip().lower()
    for b in allowed_banners:
        if b.lower() in m:
            return b
    return None


def parse_size(text, base_unit, default_size, default_format):
    if not text:
        return default_size, default_format
    s = text.lower().replace(",", ".")

    if base_unit == "ml":
        m = re.search(r"(\d+(?:\.\d+)?)\s*(ml|l)\b", s)
        if m:
            val = float(m.group(1))
            unit = m.group(2)
            size = val * 1000 if unit == "l" else val
            return size, f"{m.group(1)} {unit.upper()}"

    if base_unit == "g":
        m = re.search(r"(\d+(?:\.\d+)?)\s*(kg|g)\b", s)
        if m:
            val = float(m.group(1))
            unit = m.group(2)
            size = val * 1000 if unit == "kg" else val
            return size, f"{m.group(1)} {unit}"

    if base_unit in ("œuf", "rouleau"):
        m = re.search(r"(\d+)\s*(oeufs|œufs|rouleaux|rlx|un|unités)?\b", s)
        if m:
            val = int(m.group(1))
            if val > 0:
                return val, f"{val} {base_unit}{'s' if val > 1 and not base_unit.endswith('s') else ''}"

    return default_size, default_format


def search_flipp(query, postal_code, locale):
    params = {
        "locale": locale,
        "postal_code": postal_code,
        "q": query,
    }
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Referer": "https://flipp.com/",
    }
    resp = requests.get(FLIPP_SEARCH_URL, params=params, headers=headers, timeout=15)
    print(f"  -> HTTP {resp.status_code} pour '{query}' (postal_code={postal_code})")
    if not resp.ok:
        print(f"  -> Réponse serveur : {resp.text[:200]}")
        resp.raise_for_status()
    return resp.json().get("items", [])


def main():
    watchlist = load_json(WATCHLIST_PATH, {})
    existing = load_json(PRICES_PATH, {"catalog": []})

    postal_code = normalize_postal_code(watchlist.get("postalCode", "J4H1A1"))
    locale = watchlist.get("locale", "fr-ca")
    banners = watchlist.get("banners", ["Maxi", "Super C", "Metro", "IGA", "Walmart", "Provigo"])
    products = watchlist.get("products", [])

    existing_by_key = {item["key"]: item for item in existing.get("catalog", [])}
    new_catalog = []

    print(f"Démarrage collecte : {len(products)} produits | code postal={postal_code} | locale={locale}")

    for p in products:
        key = p["key"]
        query = (p.get("query") or p.get("name") or "").strip()
        best_by_store = {}

        if not query or len(query) > 80:
            print(f"[IGNORE] '{key}' : requête invalide ou trop longue ({len(query)} car.)")
            continue

        print(f"Recherche '{query}' ({key})...")
        try:
            items = search_flipp(query, postal_code, locale)
            print(f"  -> {len(items)} résultat(s) brut(s) retourné(s) par Flipp")
        except Exception as e:
            print(f"[AVERTISSEMENT] Échec recherche '{query}': {e}")
            items = []

        for it in items:
            merchant = it.get("merchant_name") or it.get("merchant")
            store = match_banner(merchant, banners)
            price = it.get("current_price")
            if price is None:
                price = it.get("price")
            if not store or price is None:
                continue
            try:
                price_val = round(float(price), 2)
            except (TypeError, ValueError):
                continue
            if price_val <= 0:
                continue

            combined_text = " ".join(
                str(x or "") for x in (it.get("name"), it.get("description"), it.get("post_price_text"))
            )
            size, fmt = parse_size(combined_text, p["baseUnit"], p["defaultSize"], p["defaultFormat"])

            offer = {
                "store": store,
                "format": fmt,
                "size": size,
                "price": price_val,
                "onSale": True,
            }

            prev = best_by_store.get(store)
            if not prev or (offer["price"] / max(offer["size"], 1)) < (prev["price"] / max(prev["size"], 1)):
                best_by_store[store] = offer

        print(f"  -> {len(best_by_store)} offre(s) retenue(s) pour '{key}' : {list(best_by_store.keys())}")

        prev_entry = existing_by_key.get(key, {})
        for old_offer in prev_entry.get("offers", []):
            st = old_offer.get("store")
            if st and st not in best_by_store:
                best_by_store[st] = old_offer

        new_catalog.append({
            "key": key,
            "name": p["name"],
            "family": p["family"],
            "baseUnit": p["baseUnit"],
            "offers": list(best_by_store.values()),
        })

    output = {
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "postalCode": postal_code,
        "catalog": new_catalog,
    }

    with open(PRICES_PATH, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    print(f"prices.json mis à jour avec {len(new_catalog)} produits.")


if __name__ == "__main__":
    main()
