# Menguji kontrak Actor, batas akses dan normalisasi harga.
import io
import json
import unittest
from unittest.mock import patch

from marketplace_provider import clean_search_keyword, fetch_prices, normalize_rows
from scrape import MarketplacePageError


class MarketplaceProviderTest(unittest.TestCase):
    def test_empty_timeout_rate_limit_and_dedup(self):
        from urllib.error import HTTPError
        row = dict(name="ABC Power", price=31000, url="https://shopee.co.id/product/1/2")
        data = [row, dict(row, url=row["url"]+"?utm_source=test")]
        with patch.dict("os.environ", {"APIFY_API_TOKEN": "local-test"}), patch("marketplace_provider.urlopen") as request:
            request.side_effect = TimeoutError()
            with self.assertRaises(MarketplacePageError) as failure:
                fetch_prices("shopee","ABC Power")
            self.assertEqual(failure.exception.code, "provider_unavailable")
            request.side_effect = [io.BytesIO(b"[]")]
            with self.assertRaises(MarketplacePageError) as failure:
                fetch_prices("shopee","ABC Power")
            self.assertEqual(failure.exception.code, "empty")
            request.side_effect = [HTTPError("",429,"",{"Retry-After":"0"},None),io.BytesIO(json.dumps(data).encode())]
            self.assertEqual(len(fetch_prices("shopee","ABC Power")),1)
            self.assertEqual(request.call_count,4)

    def test_lergassy_shopee_and_parsebird_tokopedia_mapping(self):
        shopee = {
            "title": "Indomie Goreng Dus isi 40 pcs",
            "currency": "IDR",
            "url": "https://shopee.co.id/product/1/2",
            "price": 108000,
            "originalPrice": 120000,
            "rating": 4.9,
            "soldTotal": 250,
            "soldDisplay": "250+ terjual",
            "shopName": "Grosir Nusantara",
            "location": "Kota Depok",
        }
        tokopedia = {
            "title": "Indomie Goreng Dus isi 48 pcs",
            "price": "Rp108.000",
            "price_number": 108000,
            "original_price": "Rp115.000",
            "rating": "4.8",
            "sold_count": "100+ terjual",
            "product_url": "https://www.tokopedia.com/toko-uji/indomie-uji",
            "shop_name": "Toko uji",
            "shop_city": "Jakarta Selatan",
        }
        cases = [
            ("shopee", "lergassy~shopee-scraper", shopee, 40, 120000, 4.9, 250, "250+ terjual", "Grosir Nusantara", "Kota Depok"),
            ("tokopedia", "parsebird~tokopedia-search-scraper", tokopedia, 48, 115000, 4.8, 100, "100+ terjual", "Toko uji", "Jakarta Selatan"),
        ]
        for platform, actor, item, quantity, orig_price, rating, sold, sold_text, shop, city in cases:
            with self.subTest(platform=platform):
                with patch.dict("os.environ", {"APIFY_API_TOKEN": "secret-test"}), patch(
                    "marketplace_provider.urlopen", return_value=io.BytesIO(json.dumps([item]).encode())
                ) as fetch:
                    [row] = fetch_prices(platform, "Indomie Goreng")
                request = fetch.call_args.args[0]
                payload = json.loads(request.data)
                if platform == "shopee":
                    self.assertEqual(payload["mode"], "search")
                    self.assertEqual(payload["country"], "ID")
                    self.assertEqual(payload["searchTerms"], ["Indomie Goreng"])
                    self.assertEqual(payload["maxItems"], 15)
                else:
                    self.assertEqual(payload["keyword"], "Indomie Goreng")
                    self.assertEqual(payload["results_wanted"], 15)
                    self.assertEqual(payload["max_pages"], 1)
                self.assertIn(actor, request.full_url)
                self.assertIn("maxTotalChargeUsd=0.12", request.full_url)
                self.assertNotIn("secret-test", request.full_url)
                self.assertEqual(request.get_header("Authorization"), "Bearer secret-test")
                self.assertEqual(
                    (row["harga"], row["hargaAsli"], row["isiPerKemasan"], row["rating"], row["terjual"], row["terjualTeks"], row["namaToko"], row["kotaToko"], row["entryMethod"]),
                    (108000, orig_price, quantity, rating, sold, sold_text, shop, city, "provider"),
                )

    def test_legacy_sian_agency_shopee_actor_still_supported(self):
        shopee = {
            "productName": "Indomie Goreng Dus isi 40 pcs",
            "currency": "IDR",
            "productUrl": "https://shopee.co.id/product/1/2",
            "price": 108000,
            "shopName": "Toko Sian",
        }
        with patch.dict(
            "os.environ",
            {"APIFY_API_TOKEN": "secret-test", "APIFY_SHOPEE_ACTOR": "sian.agency~shopee-product-scraper"},
        ), patch("marketplace_provider.urlopen", return_value=io.BytesIO(json.dumps([shopee]).encode())) as fetch:
            [row] = fetch_prices("shopee", "Indomie Goreng")
        payload = json.loads(fetch.call_args.args[0].data)
        self.assertEqual(payload, {"operation": "search", "site": "ID", "keyword": "Indomie Goreng"})
        self.assertEqual((row["harga"], row["isiPerKemasan"], row["namaToko"]), (108000, 40, "Toko Sian"))

    def test_gio21_shopee_actor_adapter(self):
        shopee = {
            "title": "Indomie Goreng Dus isi 40 pcs",
            "currency": "IDR",
            "url": "https://shopee.co.id/product/10/20",
            "price": 106000,
            "originalPrice": 115000,
            "rating": 4.9,
            "sold": 320,
            "shopName": "Gio Grosir",
            "shopLocation": "Depok",
        }
        with patch.dict(
            "os.environ",
            {"APIFY_API_TOKEN": "secret-test", "APIFY_SHOPEE_ACTOR": "gio21~shopee-scraper", "APIFY_MAX_ITEMS": "10"},
        ), patch("marketplace_provider.urlopen", return_value=io.BytesIO(json.dumps([shopee]).encode())) as fetch:
            [row] = fetch_prices("shopee", "Indomie Goreng")
        payload = json.loads(fetch.call_args.args[0].data)
        self.assertEqual(payload, {"country": "ID", "keywords": ["Indomie Goreng"], "maxItems": 10})
        self.assertEqual((row["harga"], row["hargaAsli"], row["namaToko"], row["kotaToko"]), (106000, 115000, "Gio Grosir", "Depok"))

    def test_cliqtomedia_shopee_actor_adapter(self):
        shopee = {
            "name": "Indomie Goreng Dus isi 40 pcs",
            "currency": "IDR",
            "url": "https://shopee.co.id/product/16984490/10995626229",
            "price": 105000,
            "originalPrice": None,
            "rating": None,
            "sold": None,
            "shopName": "grosirindomiebandung",
            "location": "KOTA BANDUNG",
        }
        with patch.dict(
            "os.environ",
            {"APIFY_API_TOKEN": "secret-test", "APIFY_SHOPEE_ACTOR": "cliqtomedia~shopee-scraper", "APIFY_MAX_ITEMS": "10"},
        ), patch("marketplace_provider.urlopen", return_value=io.BytesIO(json.dumps([shopee]).encode())) as fetch:
            [row] = fetch_prices("shopee", "Indomie Goreng")
        payload = json.loads(fetch.call_args.args[0].data)
        self.assertEqual(payload, {"mode": "search", "country": "id", "keywords": ["Indomie Goreng"], "maxItems": 10})
        self.assertEqual((row["harga"], row["namaToko"], row["kotaToko"]), (105000, "grosirindomiebandung", "KOTA BANDUNG"))

    def test_unsafe_and_uncertain_listings_are_not_rankable(self):
        base = {"productName": "Indomie Goreng isi 40 pcs", "currency": "IDR",
                "productUrl": "https://shopee.co.id/product/1/2", "price": 108000}
        self.assertEqual(normalize_rows("shopee", "Indomie Goreng", [
            {**base, "currency": "MYR"},
            {**base, "productName": "Indomie Goreng Cup isi 40 pcs"},
            {**base, "productUrl": "https://shopee.co.id.example.com/product/1/2"},
        ], ""), [])
        [row] = normalize_rows("shopee", "Indomie Goreng", [{**base, "skuCombinationCount": 2}], "")
        self.assertIsNone(row["harga"])

    def test_missing_token_does_not_send_an_api_request(self):
        with patch.dict("os.environ", {"APIFY_API_TOKEN": ""}), patch("marketplace_provider.urlopen") as fetch:
            with self.assertRaises(MarketplacePageError) as failure:
                fetch_prices("shopee", "Indomie")
            self.assertEqual(failure.exception.code, "provider_unconfigured")
            fetch.assert_not_called()

    def test_unclear_variant_is_visible_but_flagged(self):
        [row] = normalize_rows("shopee", "ABC Power", [{
            "productName": "Baterai ABC Power AAA isi 12 pcs", "currency": "IDR",
            "productUrl": "https://shopee.co.id/product/1/2", "price": 33300,
        }], "")
        self.assertEqual((row["harga"], row["statusProduk"]), (33300, "perlu_verifikasi"))

    def test_clean_search_keyword_strips_receipt_ocr_tags(self):
        self.assertEqual(clean_search_keyword("Indomie Goreng"), "Indomie Goreng")
        self.assertEqual(
            clean_search_keyword("ALE ALE COCOPANDAN CUP 180 ML (isi 24 PCS) (SEQ 001)"),
            "ALE ALE COCOPANDAN CUP 180 ML",
        )

    def test_free_plan_notice_maps_to_provider_limit(self):
        notice_row = [{
            "type": "notice",
            "notice": "Apify Free plan: 1 search and 1 product page a day per account. Today's search is already used.",
        }]
        with patch.dict("os.environ", {"APIFY_API_TOKEN": "secret-test"}), patch(
            "marketplace_provider.urlopen", return_value=io.BytesIO(json.dumps(notice_row).encode())
        ):
            with self.assertRaises(MarketplacePageError) as failure:
                fetch_prices("shopee", "Indomie Goreng")
            self.assertEqual(failure.exception.code, "provider_limit")
