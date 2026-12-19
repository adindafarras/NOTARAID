# Memetakan respons Actor Apify ke harga produk yang bisa dibandingkan.
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

from scrape import MarketplacePageError, allowed_url, comparable_identity, package_info, parse_price, product_identity


DEFAULT_ACTORS = {
    "shopee": "lergassy~shopee-scraper",
    "tokopedia": "parsebird~tokopedia-search-scraper",
}


def get_actor_id(platform):
    env_key = "APIFY_SHOPEE_ACTOR" if platform == "shopee" else "APIFY_TOKOPEDIA_ACTOR"
    custom = os.environ.get(env_key, "").strip().replace("/", "~")
    return custom or DEFAULT_ACTORS[platform]


def get_max_items():
    raw = os.environ.get("APIFY_MAX_ITEMS", "15").strip()
    try:
        value = int(raw)
    except ValueError:
        value = 15
    return max(1, min(20, value))


def clean_search_keyword(keyword):
    text = str(keyword or "")
    # Buang tag kemasan/urutan dari hasil OCR nota, mis. "(isi 24 PCS)", "(SEQ 001)"
    text = re.sub(r"\(\s*(?:isi|seq)\b[^)]*\)", " ", text, flags=re.I)
    text = re.sub(r"\s+", " ", text).strip()
    return text or str(keyword or "").strip()


def get_max_pages():
    """Batasi penelusuran agar pagination tidak melampaui anggaran."""
    try:
        return max(1, min(3, int(os.getenv("APIFY_MAX_PAGES", "1"))))
    except ValueError:
        return 1


def build_actor_input(platform, actor_id, search_keyword, max_items):
    if platform == "shopee":
        if actor_id.startswith("lergassy~"):
            return {
                "mode": "search",
                "country": "ID",
                "searchTerms": [search_keyword],
                "maxItems": max_items,
                "enrichProducts": False,
                "fullCardDetails": False,
                "includeShopAndReviews": False,
            }
        if actor_id.startswith("gio21~"):
            return {
                "country": "ID",
                "keywords": [search_keyword],
                "maxItems": max(10, max_items),
            }
        if actor_id.startswith("cliqtomedia~"):
            return {
                "mode": "search",
                "country": "id",
                "keywords": [search_keyword],
                "maxItems": max_items,
            }
        return {"operation": "search", "site": "ID", "keyword": search_keyword}
    return {
        "keyword": search_keyword,
        "results_wanted": max_items,
        "max_pages": get_max_pages(),
    }


def _first_non_empty(item, *keys):
    for key in keys:
        if key in item and item[key] not in (None, ""):
            return item[key]
    return None


def _extract_nested(item, parent_keys, child_keys):
    for pkey in parent_keys:
        parent = item.get(pkey)
        if isinstance(parent, dict):
            found = _first_non_empty(parent, *child_keys)
            if found is not None:
                return found
    return None


def _extract_price(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        if 0 < value <= 1e9 and float(value).is_integer():
            return int(value)
        return None
    if isinstance(value, str):
        return parse_price(value)
    return None


def _extract_rating(value):
    if isinstance(value, bool) or value is None:
        return None
    try:
        num = float(str(value).replace(",", ".").strip())
    except ValueError:
        return None
    if 0 <= num <= 5:
        return round(num, 2)
    return None


def _extract_sold(value):
    if isinstance(value, bool) or value is None:
        return None, None
    if isinstance(value, (int, float)):
        if value >= 0:
            count = int(value)
            return count, f"{count} terjual"
        return None, None
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None, None
        match = re.search(r"(\d+(?:[.,]\d+)?)\s*(rb|k|jt)?", text, re.I)
        if not match:
            return None, text[:60]
        raw_num = match.group(1)
        suffix = (match.group(2) or "").lower()
        try:
            if suffix in ("rb", "k"):
                count = int(round(float(raw_num.replace(",", ".")) * 1000))
            elif suffix == "jt":
                count = int(round(float(raw_num.replace(",", ".")) * 1_000_000))
            else:
                count = int(raw_num.replace(".", "").replace(",", ""))
        except ValueError:
            count = None
        return count, text[:60]
    return None, None


def _clean_text(value, limit):
    if isinstance(value, str):
        cleaned = re.sub(r"\s+", " ", value).strip()
        return cleaned[:limit] if cleaned else None
    return None


def normalize_rows(platform, keyword, rows, timestamp):
    """Pisahkan produk yang cocok dari kandidat dengan varian belum pasti."""
    listings = {}
    candidates = {}
    expected, expected_sizes = product_identity(keyword)
    for item in rows:
        if not isinstance(item, dict) or item.get("status") == "error" or item.get("type") in ("notice", "error"):
            continue
        shopee = platform == "shopee"
        title = _first_non_empty(item, "title", "productName", "name", "productTitle", "product title")
        url = _first_non_empty(item, "url", "productUrl", "product_url", "productURL", "product URL", "link")
        if not isinstance(title, str):
            continue
        title = re.sub(r"\s+", " ", title).strip()
        if not title:
            continue
        exact = comparable_identity(keyword, title)
        if not exact:
            actual, actual_sizes = product_identity(title)
            if (len(expected) < 2 or not expected < actual or (expected_sizes and expected_sizes != actual_sizes)
                    or actual & ({"cup", "tester", "bonus", "gratis", "replika"} - expected)):
                continue
        if not isinstance(url, str) or not allowed_url(platform, url):
            continue
        parsed = urlsplit(url)
        if shopee:
            currency = _first_non_empty(item, "currency", "currencyCode")
            if currency is not None and str(currency).upper() != "IDR":
                continue
            if not re.search(r"(?:/product/\d+/\d+|-i\.\d+\.\d+)/?$", parsed.path):
                continue
            amount = _extract_price(_first_non_empty(item, "price", "currentPrice", "salePrice"))
        else:
            if not re.fullmatch(r"/(?!p/|find/|search/)[^/]+/[^/]+/?", parsed.path):
                continue
            raw_num = item.get("price_number")
            raw_str = item.get("price")
            if raw_num is not None:
                amount = _extract_price(raw_num)
                if isinstance(raw_str, str) and parse_price(raw_str) != amount:
                    amount = None
            else:
                amount = _extract_price(raw_str)
        # Gunakan URL asli untuk tautan, abaikan parameter pelacakan saat deduplikasi.
        url = urlunsplit(parsed._replace(fragment=""))
        key = parsed.path.rstrip("/")
        if shopee:
            key = tuple(re.findall(r"\d+", key)[-2:])
            variant = re.search(r"(?:^|&)(?:display_)?model_id=(\d+)(?:&|$)", parsed.query)
            if variant:
                key += (variant.group(1),)
            maximum = _extract_price(item.get("priceMax"))
            if maximum and maximum != amount:
                amount = None
        variants = item.get("skuCombinationCount")
        if (isinstance(variants, int) and variants > 1) or re.search(r"\b(?:voucher|pilih varian)\b", title, re.I):
            amount = None
        price = amount if isinstance(amount, int) and 0 < amount <= 1e9 else None

        original_price = _extract_price(
            _first_non_empty(item, "originalPrice", "original_price", "priceBeforeDiscount", "price_before_discount")
        )
        size, unit = package_info(title)
        shop = _clean_text(
            _first_non_empty(item, "shopName", "shop_name", "sellerName", "shop name")
            or _extract_nested(item, ("seller", "shop"), ("name", "shopName", "sellerName")),
            120,
        )
        if not shop and shopee and item.get("shopId"):
            shop_prefix = "Shopee Mall" if item.get("isOfficialShop") else "Toko Shopee"
            shop = f"{shop_prefix} #{item['shopId']}"[:120]
        shop_city = _clean_text(
            _first_non_empty(item, "shopLocation", "shop_location", "shop_city", "shopCity", "location", "city")
            or _extract_nested(item, ("seller", "shop"), ("location", "city", "shopLocation", "shop_city")),
            80,
        )
        rating = _extract_rating(_first_non_empty(item, "rating", "productRating", "itemRating", "ratingStar"))
        raw_sold_val = _first_non_empty(
            item, "soldTotal", "sold", "historicalSold", "soldCount", "sold_count", "count_sold", "historical_sold", "soldRecent"
        )
        raw_sold_display = _first_non_empty(item, "soldDisplay", "sold_count", "soldCount")
        sold, sold_text = _extract_sold(raw_sold_val)
        if isinstance(raw_sold_display, str) and raw_sold_display.strip():
            disp_num, disp_text = _extract_sold(raw_sold_display)
            if sold is None:
                sold = disp_num
            sold_text = disp_text or sold_text
        group = listings if exact else candidates
        if key in group and not group[key]["harga"] and price:
            del group[key]
        group.setdefault(key, {
            "namaProduk": title[:250],
            "namaToko": shop,
            "kotaToko": shop_city,
            "url": url,
            "harga": price,
            "hargaAsli": original_price,
            "isiPerKemasan": size,
            "satuanKemasan": unit,
            "rating": rating,
            "terjual": sold,
            "terjualTeks": sold_text,
            "statusIsi": "terdeteksi" if size else "tidak_pasti",
            "statusHarga": "terdeteksi" if price else "tidak_pasti",
            "statusProduk": "cocok" if exact else "perlu_verifikasi",
            "scrapedAt": timestamp,
            "entryMethod": "provider",
        })
    priced = [row for row in listings.values() if row["harga"]]
    if not priced:
        priced = [row for row in candidates.values() if row["harga"]][:5]
    return priced[:20] or list((listings or candidates).values())[:5]


def fetch_prices(platform, keyword):
    """Minta dataset terbatas dan validasi harga sebelum meneruskan ke worker."""
    token = os.environ.get("APIFY_API_TOKEN", "").strip()
    if not token:
        raise MarketplacePageError("provider_unconfigured")
    search_keyword = clean_search_keyword(keyword)
    actor_id = get_actor_id(platform)
    max_items = get_max_items()
    body = build_actor_input(platform, actor_id, search_keyword, max_items)
    params = urlencode({
        "timeout": 120,
        "maxItems": max_items,
        "limit": max_items,
        "maxTotalChargeUsd": "0.12",
        "forcePermissionLevel": "LIMITED_PERMISSIONS",
    })
    request = Request(
        f"https://api.apify.com/v2/actors/{actor_id}/run-sync-get-dataset-items?{params}",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    request.add_unredirected_header("Authorization", f"Bearer {token}")
    # Ulangi hanya penolakan eksplisit, timeout POST bisa berarti Actor sudah ditagih.
    for attempt in range(2):
        try:
            with urlopen(request, timeout=130) as response:
                rows = json.loads(response.read(2 * 1024 * 1024))
            break
        except HTTPError as error:
            wait = (error.headers or {}).get("Retry-After", "2")
            if error.code == 429 and not attempt and wait.isdigit() and int(wait) <= 5:
                time.sleep(int(wait))
                continue
            code = "provider_auth" if error.code in (401, 403) else "provider_limit" if error.code in (402, 429) else "provider_unavailable"
            print(f"APIFY_DETAIL:{platform} HTTP {error.code}", file=sys.stderr)
            raise MarketplacePageError(code) from error
        except (URLError, TimeoutError, ValueError) as error:
            raise MarketplacePageError("provider_unavailable") from error
    if not isinstance(rows, list) or (rows and all(isinstance(row, dict) and row.get("status") == "error" for row in rows)):
        print(f"APIFY_DETAIL:{platform} actor={actor_id} respons tidak berisi daftar produk", file=sys.stderr)
        raise MarketplacePageError("provider_unavailable")
    notice_texts = [
        str(row.get("notice") or "")
        for row in rows
        if isinstance(row, dict) and row.get("type") == "notice"
    ]
    if rows and len(notice_texts) == len(rows):
        combined_notice = " ".join(notice_texts)
        if re.search(r"free plan|allowance|quota|limit|already used", combined_notice, re.I):
            print(f"APIFY_DETAIL:{platform} batas provider", file=sys.stderr)
            raise MarketplacePageError("provider_limit")
    listings = normalize_rows(platform, search_keyword, rows, datetime.now(timezone.utc).isoformat())
    if not any(row["harga"] for row in listings):
        raise MarketplacePageError("empty" if not rows else "unreadable")
    return listings[:max_items]


if __name__ == "__main__":
    try:
        print(json.dumps(fetch_prices(*sys.argv[1:])))
    except MarketplacePageError as error:
        print(f"MARKETPLACE_ERROR:{error.code}", file=sys.stderr)
        sys.exit(1)
