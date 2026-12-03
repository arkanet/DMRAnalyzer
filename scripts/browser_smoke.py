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
                             ("[data-download='Neighbor.csv']","Neighbor.csv"),("[data-download='Canali.csv']","Canali.csv"),("[data-download='Evidenze.json']","Evidenze.json"),
                             ("#save-html","Report.html"),("#save-zip","Rapporto.zip")]
                for selector, name in downloads:
                    with page.expect_download() as downloaded:
                        page.locator(selector).click()
                    downloaded.value.save_as(out / name)
                assert json.loads((out / "Evidenze.json").read_text())["summary"]["sites"] == 4
                with zipfile.ZipFile(out / "Rapporto.zip") as z:
                    assert z.testzip() is None
                    assert len(z.namelist()) == 6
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
                # The second demo exercises protocol switching and distinct LSN/LCN
                # fields through the actual upload UI, not just Python exports.
                page.locator("#demo-mototrbo").click()
                page.wait_for_function("document.getElementById('file-name').textContent.includes('mototrbo_demo.zip')")
                page.locator('summary').click()
                page.locator('#cap-group').fill('DEMO')
                page.locator('#channel-map').fill('CAPACITY_PLUS:DEMO;2;4;462.25000')
                page.locator("#analyze").click()
                page.wait_for_url("**/reports/*.html", timeout=30000)
                assert page.locator("#network option").count() == 3
                page.locator("#network").select_option("HUGE:1")
                assert 'Capacity Max' in page.locator('#title').inner_text()
                assert '120' in page.locator('#traffic').inner_text()
                page.locator("#network").select_option("CONNECT_PLUS:12")
                assert page.locator('#sites tr').count() == 3
                assert '30' in page.locator('#traffic').inner_text()
                assert '15' in page.locator('#traffic').inner_text()
                cap_key = page.evaluate("REPORT.data.networks.find(n=>n.protocol==='CAPACITY_PLUS').key")
                page.locator("#network").select_option(cap_key)
                assert 'Gruppo' in page.locator('#title').inner_text()
                assert 'rest' in page.locator('#traffic').inner_text()
                page.locator('#focus').select_option('1')
                assert 'REST LSN' in page.locator('#detail').inner_text().upper()
                assert '462.25000' in page.locator('#detail').inner_text()
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), page.evaluate("""Array.from(document.querySelectorAll('main *')).filter(e=>e.getClientRects().length&&!e.closest('.scroll,#graph')&&e.getBoundingClientRect().right>innerWidth).slice(0,12).map(e=>({tag:e.tagName,id:e.id,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right,text:e.textContent.slice(0,100)}))""")
                with page.expect_download() as downloaded:
                    page.locator('#save-zip').click()
                downloaded.value.save_as(out / 'MOTOTRBO.zip')
                with zipfile.ZipFile(out / 'MOTOTRBO.zip') as archive:
                    assert archive.testzip() is None
                    assert 'Canali.csv' in archive.namelist()
                    result = json.loads(archive.read('Evidenze.json'))
                    assert {n['protocol'] for n in result['networks']} == {'CAPACITY_MAX','CAPACITY_PLUS','CONNECT_PLUS'}
                assert not errors, errors
                browser.close()
            print("Browser check passed: upload, filters, site details, seven downloads, ZIP CRC, offline HTML and mobile layout.")
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
