# Membaca halaman marketplace dan memvalidasi identitas serta kemasan produk.
import json
import os
import re
import sys
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote_plus, urljoin, urlsplit, urlunsplit

from bs4 import BeautifulSoup


DOMAINS = {"shopee": "shopee.co.id", "tokopedia": "tokopedia.com"}
SAMPLE_SELECTORS = {
    "shopee": {"card": ".shopee-card", "title": ".name", "price": ".price", "shop": ".shop", "link": "a[href]"},
    "tokopedia": {"card": "article.tokopedia-card", "title": "h3", "price": ".amount", "shop": ".seller", "link": "a[href]"},
}


class MarketplacePageError(Exception):
    def __init__(self, code):
        self.code = code


PACK = r"dus|box|karton|pak|pack|renceng"
COUNT = r"pcs|buah|bungkus|sachet|saset|botol|cup"
MEASURE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(ml|kg|gr|mg|g|l)\b", re.I)
PACK_COUNT = re.compile(
    rf"(?<!\w)(?:(?P<pack>{PACK})\s*(?:isi\s*)?(?P<packed>\d+)(?![.,]\d|\d|\s*(?:ml|kg|gr|mg|g|l)\b)"
    rf"|(?:isi|per\s+(?:{PACK}))\s*(?P<stated>\d+)(?![.,]\d|\d|\s*(?:ml|kg|gr|mg|g|l)\b)"
    rf"|(?P<count>\d+)\s*(?:{COUNT})\b"
    rf"|(?P<multiplier>\d+)\s*[x×]\s*\d+(?:[.,]\d+)?\s*(?:ml|kg|gr|mg|g|l)\b"
    rf"|[x×]\s*(?P<times>\d+)(?![.,]\d|\d|\s*(?:ml|kg|gr|mg|g|l)\b))",
    re.I,
)


def package_info(title):
    if re.search(r"\b(?:pilih varian|varian isi|mix|campur)\b|\b\d+\s*(?:[-–/]|atau)\s*\d+\s*(?:pcs|buah|bungkus)\b", title, re.I):
        return None, None
    if re.search(rf"\b\d+\s*[x×]\s*\d+\s*(?:{COUNT})\b|\b(?:[2-9]|\d{{2,}})\s+(?:{PACK})\b", title, re.I):
        return None, None
    quantities = {int(next(value for name, value in match.groupdict().items() if name != "pack" and value))
                  for match in PACK_COUNT.finditer(title)}
    pack = re.search(rf"\b({PACK})\b", title, re.I)
    if len(quantities) != 1 or not 0 < next(iter(quantities)) <= 1000:
        return None, pack[0].lower() if pack else None
    return quantities.pop(), pack[0].lower() if pack else None


def product_identity(text):
    text = text.casefold()
    amounts = {(value.replace(",", "."), "g" if unit == "gr" else unit)
               for value, unit in MEASURE.findall(text)}
    text = re.sub(r"(\d+)\s*[x×]\s*(?=\d)", "", text)
    text = MEASURE.sub(" ", text)
    text = re.sub(rf"\b1\s+({PACK})\b", r"\1", text)
    text = PACK_COUNT.sub(" ", text)
    text = re.sub(rf"\b(?:{PACK}|official|resmi|grosir|harga|promo|original|isi|pcs)\b", " ", text)
    return set(re.findall(r"[^\W_]+", text)), amounts


def comparable_identity(name, title):
    expected, expected_sizes = product_identity(name)
    actual, actual_sizes = product_identity(title)
    if not expected or not expected.issubset(actual):
        return False
    if expected_sizes and expected_sizes != actual_sizes:
        return False
    return expected == actual


def parse_price(text):
    match = re.fullmatch(r"\s*(?:rp\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,00)?\s*", text, re.I)
    if not match:
        return None
    return int(match[1].replace(".", "")) or None


def allowed_url(platform, url):
    try:
        parsed = urlsplit(url)
        if parsed.port not in (None, 443):
            return False
    except (TypeError, ValueError):
        return False
    domain = DOMAINS[platform]
    host = parsed.hostname or ""
    return parsed.scheme == "https" and not parsed.username and not parsed.password and (
        host == domain or host.endswith(f".{domain}"))


def login_page(url):
    return bool(re.search(r"/login(?:/|$)", urlsplit(url).path, re.I))


@contextmanager
def browser_context(playwright, profile=None, *, headless=True):
    channel = os.environ.get("MARKETPLACE_BROWSER_CHANNEL")
    if channel is None and Path(os.environ.get("ProgramFiles", "C:/Program Files"),
                                "Google/Chrome/Application/chrome.exe").is_file():
        channel = "chrome"
    options = {"channel": channel or None, "headless": headless}
    if profile is not None:
        context = playwright.chromium.launch_persistent_context(profile, **options)
        try:
            yield context
        finally:
            context.close()
    else:
        browser = playwright.chromium.launch(**options)
        try:
            yield browser.new_context()
        finally:
            browser.close()


def parse_listings(platform, html, selectors, keyword, date):
    def value(card, name):
        node = card.select_one(selectors[name]) if selectors.get(name) else None
        return node.get_text(" ", strip=True) if node else ""

    soup = BeautifulSoup(html, "html.parser")
    results = {}
    for card in soup.select(selectors["card"], limit=60):
        title = value(card, "title")
        if not comparable_identity(keyword, title):
            continue
        link = card.select_one(selectors["link"])
        url = urljoin(f"https://{DOMAINS[platform]}/", link.get("href", "")) if link else ""
        if not allowed_url(platform, url):
            continue
        parsed = urlsplit(url)
        if parsed.path in ("", "/", "/search"):
            continue
        url = urlunsplit(parsed._replace(fragment=""))
        size, package = package_info(title)
        price = parse_price(value(card, "price"))
        if re.search(r"\b(?:voucher|pilih varian)\b", value(card, "qualification"), re.I):
            price = None
        results.setdefault(url, {
            "namaProduk": title, "namaToko": value(card, "shop") or None, "url": url,
            "harga": price, "isiPerKemasan": size, "satuanKemasan": package,
            "statusIsi": "terdeteksi" if size else "tidak_pasti",
            "statusHarga": "terdeteksi" if price else "tidak_pasti", "scrapedAt": date,
        })
    return list(results.values())[:30]


def live_page(platform, keyword, profile=None):
    from playwright.sync_api import Error as BrowserError
    from playwright.sync_api import TimeoutError as BrowserTimeout, sync_playwright

    config_path = Path(os.environ.get("MARKETPLACE_LIVE_CONFIG") or Path(__file__).with_name("live-selectors.json"))
    config = json.loads(config_path.read_text(encoding="utf-8"))[platform]
    url = config["url"].replace("{keyword}", quote_plus(keyword))
    if not allowed_url(platform, url):
        raise ValueError("URL pencarian tidak sesuai dengan platform.")
    selectors = config["selectors"]
    if profile is not None:
        profile = Path(profile)
        if not (profile / ".session-ready").is_file():
            raise MarketplacePageError("session_required")
    with sync_playwright() as playwright, browser_context(playwright, profile) as context:
        page = context.pages[0] if context.pages else context.new_page()
        try:
            response = page.goto(url, timeout=25000, wait_until="domcontentloaded")
        except BrowserError as error:
            raise MarketplacePageError("unavailable") from error
        if profile is not None and (login_page(page.url) or (response and response.status == 401)):
            raise MarketplacePageError("session_required")
        if response and response.status in (401, 403, 429):
            raise MarketplacePageError("restricted")
        if not response or not response.ok or not allowed_url(platform, page.url):
            raise MarketplacePageError("unavailable")
        def access_restricted():
            return (
                re.search(r"/(?:login|captcha|verify)(?:[/?]|$)", page.url, re.I)
                or page.get_by_text(
                    re.compile(r"verifikasi keamanan|verify you are human|access denied", re.I)
                ).first.is_visible()
            )

        def access_error():
            return "session_required" if profile is not None and login_page(page.url) else "restricted"

        if access_restricted():
            raise MarketplacePageError(access_error())
        first_card = page.locator(selectors["card"]).filter(has=page.locator(selectors["title"])).first
        try:
            first_card.wait_for(timeout=5000, state="visible")
        except BrowserTimeout:
            if access_restricted():
                raise MarketplacePageError(access_error())
            # Sebagian kartu baru dimuat ketika area hasil pencarian masuk viewport.
            page.mouse.wheel(0, 680)
            try:
                first_card.wait_for(timeout=7000, state="visible")
            except BrowserTimeout as error:
                if access_restricted():
                    raise MarketplacePageError(access_error()) from error
                raise MarketplacePageError("unreadable") from error
        return page.content(), selectors, datetime.now(timezone.utc).isoformat()


def main(platform, mode, keyword, profile=None):
    if platform not in DOMAINS:
        raise ValueError("Platform tidak dikenal.")
    if mode == "sample":
        path = Path(os.environ["MARKETPLACE_SAMPLE_DIR"]) / f"{platform}.html"
        date = datetime.fromisoformat(os.environ["MARKETPLACE_SAMPLE_DATE"])
        if date.tzinfo is None:
            raise ValueError("Tanggal sampel perlu zona waktu.")
        selectors = SAMPLE_SELECTORS[platform]
        if config_path := os.environ.get("MARKETPLACE_SAMPLE_SELECTORS"):
            selectors = json.loads(Path(config_path).read_text(encoding="utf-8"))[platform]
        html, date = path.read_text(encoding="utf-8"), date.isoformat()
    elif mode == "live":
        html, selectors, date = live_page(platform, keyword, profile)
    else:
        raise ValueError("Sumber tidak dikenal.")
    print(json.dumps(parse_listings(platform, html, selectors, keyword, date)))


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except MarketplacePageError as error:
        print(f"MARKETPLACE_ERROR:{error.code}", file=sys.stderr)
        sys.exit(1)
