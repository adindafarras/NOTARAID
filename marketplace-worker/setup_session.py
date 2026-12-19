"""Open a dedicated marketplace profile for the application operator."""

import sys
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import Error as BrowserError, sync_playwright

from scrape import DOMAINS, allowed_url, browser_context, login_page


def setup(platform, profile_path):
    profile = Path(profile_path)
    profile.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright, browser_context(playwright, profile, headless=False) as context:
        page = context.pages[0] if context.pages else context.new_page()
        hostname = "www.tokopedia.com" if platform == "tokopedia" else DOMAINS[platform]
        try:
            page.goto(f"https://{hostname}/", wait_until="domcontentloaded", timeout=15000)
        except BrowserError:
            print(f"Halaman belum terbuka. Buka https://{hostname}/ dari jendela Chrome profil sistem ini.", flush=True)
        confirmed = input(
            f"Masuk ke akun sistem {platform} di jendela Chrome. "
            "Saat halaman akun atau beranda sudah terbuka, ketik SIMPAN di sini lalu tekan Enter: "
        ).strip().casefold()
        if confirmed != "simpan" or not any(
            allowed_url(platform, tab.url) and not login_page(tab.url) for tab in context.pages
        ):
            raise SystemExit("Sesi belum disiapkan.")
    (profile / ".session-ready").write_text(datetime.now(timezone.utc).isoformat(), encoding="utf-8")
    print(f"Profil sistem {platform} tersimpan. Worker akan menggunakannya untuk pencarian berikutnya.")


if __name__ == "__main__":
    setup(*sys.argv[1:])
