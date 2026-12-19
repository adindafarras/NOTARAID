# Menguji ekstraksi produk, harga dan isi kemasan dari halaman marketplace.
import unittest
from scrape import comparable_identity, package_info, parse_price


class MarketplaceParserTest(unittest.TestCase):
    def test_quantity_requires_an_explicit_count(self):
        for title, expected in [
            ("Indomie Goreng Dus isi 40 pcs", (40, "dus")),
            ("Indomie Goreng 5x85g", (5, None)),
            ("Indomie Goreng 85 g", (None, None)),
            ("Indomie Goreng per pak 5", (5, "pak")),
            ("Indomie Goreng isi 40 g", (None, None)),
            ("Indomie Goreng Dus 40 48 pcs", (None, "dus")),
            ("Indomie Goreng 5–10 pcs", (None, None)),
            ("Indomie Goreng 2 × 24 pcs", (None, None)),
            ("Indomie Goreng 2 dus isi 40", (None, None)),
            ("Indomie Goreng x40", (40, None)),
        ]:
            with self.subTest(title=title):
                self.assertEqual(package_info(title), expected)

    def test_variant_and_size_must_match(self):
        for title, matches in [
            ("Indomie Goreng Original 5×85g", True),
            ("Indomie Goreng Cup 5×85g", False),
            ("Indomie Goreng Pedas 5×85g", False),
            ("Indomie Goreng 5×95g", False),
        ]:
            self.assertEqual(comparable_identity("Indomie Goreng 85 g", title), matches)
        self.assertFalse(comparable_identity("ABC Power A2", "ABC Power A3 isi 12 pcs"))

    def test_price_must_be_a_single_amount(self):
        self.assertEqual(parse_price("Rp108.000"), 108000)
        self.assertIsNone(parse_price("Rp6.000–Rp16.000"))
        self.assertIsNone(parse_price(""))


if __name__ == "__main__":
    unittest.main()
