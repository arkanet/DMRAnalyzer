"""Optional development check. Requires Playwright and an installed Chrome browser."""

import argparse
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--browser", help="Chrome executable; defaults to google-chrome or chromium")
    parser.add_argument("--output", type=pathlib.Path, help="Optional directory for screenshots and downloaded files")
    args = parser.parse_args()
    from playwright.sync_api import sync_playwright
    executable = args.browser or shutil.which("google-chrome") or shutil.which("chromium")
    if not executable:
        parser.error("Install Chrome or pass --browser /path/to/chrome")
    with tempfile.TemporaryDirectory(prefix="dmranalyzer-browser-") as temp:
        out = args.output or pathlib.Path(temp)
        out.mkdir(parents=True, exist_ok=True)
        server = subprocess.Popen([sys.executable, "-u", "-m", "dmranalyzer", "--no-browser", "--port", "0"], cwd=ROOT,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        try:
            line = server.stdout.readline()
            match = re.search(r"http://127\.0\.0\.1:\d+", line)
            if not match:
                raise RuntimeError("Local server did not start: " + line)
            address = match[0]
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True, executable_path=executable, args=["--no-sandbox"])
                page = browser.new_page(viewport={"width":1360,"height":1000}, accept_downloads=True)
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(address)
                page.screenshot(path=str(out / "upload-desktop.png"), full_page=True)
                page.locator("#demo").click()
                page.wait_for_function("document.getElementById('file-name').textContent.includes('demo.zip')")
                page.locator("#analyze").click()
                page.wait_for_url("**/reports/*.html", timeout=30000)
                assert page.locator("#sites tr").count() == 4
                page.locator("#filter").select_option("R")
                assert page.locator("#sites tr").count() == 3
                page.locator("#filter").select_option("P")
                assert page.locator("#sites tr").count() == 1
                page.locator("#sites tr").click()
                assert page.locator("#detail-title").inner_text() == "Site 4"
                page.locator("#filter").select_option("all")
                page.locator("#focus").select_option("all")
                page.screenshot(path=str(out / "report-desktop.png"), full_page=True)
                downloads = [("[data-download='Rete.txt']","Rete.txt"),("[data-download='Siti.csv']","Siti.csv"),
                             ("[data-download='Neighbor.csv']","Neighbor.csv"),("[data-download='Evidenze.json']","Evidenze.json"),
                             ("#save-html","Report.html"),("#save-zip","Rapporto.zip")]
                for selector, name in downloads:
                    with page.expect_download() as downloaded:
                        page.locator(selector).click()
                    downloaded.value.save_as(out / name)
                assert json.loads((out / "Evidenze.json").read_text())["summary"]["sites"] == 4
                with zipfile.ZipFile(out / "Rapporto.zip") as z:
                    assert z.testzip() is None
                    assert len(z.namelist()) == 5
                    assert json.loads(z.read("Evidenze.json"))["summary"]["edges"] == 9
                page.goto((out / "Report.html").resolve().as_uri())
                page.wait_for_selector("#sites tr")
                assert page.locator("#sites tr").count() == 4
                assert page.locator("#new-analysis").is_hidden()
                page.set_viewport_size({"width":390,"height":844})
                page.screenshot(path=str(out / "report-mobile.png"), full_page=True)
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "report mobile overflow"
                page.goto(address)
                page.screenshot(path=str(out / "upload-mobile.png"), full_page=True)
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "upload mobile overflow"
                assert not errors, errors
                browser.close()
            print("Browser check passed: upload, filters, site details, six downloads, ZIP CRC, offline HTML and mobile layout.")
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
