"""Optional development check. Requires Playwright and an installed Chrome browser."""

import argparse
import io
import json
import pathlib
import os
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
        reference=os.environ.get('RADIOFOUNDRY_ROOT',str(ROOT/'.compat/radiofoundry'))
        subprocess.run(['node',str(ROOT/'scripts/merge_fixture.mjs'),reference,str(out)],check=True)
        subprocess.run([sys.executable,'-c','import sys,pathlib;sys.path.insert(0,"tests");from test_recognition import ras_capture;ras_capture(pathlib.Path(sys.argv[1]))',str(out)],cwd=ROOT,check=True)
        subprocess.run([sys.executable,'-c','import sys,pathlib;sys.path.insert(0,"tests");from test_evidence_consistency import identifier_capture;identifier_capture(pathlib.Path(sys.argv[1]))',str(out/'correlated.zip')],cwd=ROOT,check=True)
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
                posts = []
                page.on('request',lambda r: posts.append(r.url) if r.method=='POST' else None)
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(address)
                page.screenshot(path=str(out / "upload-desktop.png"), full_page=True)
                page.locator("#demo").click()
                page.wait_for_function("document.getElementById('file-name').textContent.includes('demo.zip')")
                page.locator('summary').click()
                page.locator('#all-calls').fill('LARGE:9;9999;Generale demo')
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
                page.locator('#identifier-kind').select_option('radio')
                page.locator('#identifier-search').fill('1001')
                assert page.locator('#identifier-table tbody tr').count()==1
                assert '1, 2' in page.locator('#identifier-table').inner_text()
                page.locator('#identifier-site').select_option('1')
                assert page.locator('#identifier-table tbody tr').count()==1
                page.locator('#identifier-search').fill('')
                page.locator('#identifier-kind').select_option('all_call')
                assert page.locator('#identifier-table tbody tr').count()==1
                assert '9999' in page.locator('#identifier-table').inner_text()
                page.locator('#identifier-site').select_option('all')
                assert page.locator('#identifier-table tbody tr').count()==2
                page.locator('#identifier-table tbody tr').first.click()
                assert 'call_events' in page.locator('#identifier-detail').inner_text()
                page.locator('#identifier-kind').select_option('all')
                assert page.locator('#cp-master-0-1').input_value()=='1'
                assert page.locator('#cp-master-0-2').input_value()=='2'
                page.locator('#cp-master-0-1').fill('0')
                page.locator('#cp-preview').click()
                assert 'candidato' in page.locator('#cp-status').inner_text()
                page.locator('#cp-provisional').check()
                page.locator('#cp-contacts').check()
                assert page.locator('#cp-par-0 option').count()==5
                page.locator('#cp-par-0').select_option('0')
                page.locator('#cp-preview').click()
                assert 'incompatibile' in page.locator('#cp-status').inner_text()
                page.locator('#cp-par-0').select_option('3')
                page.locator('#cp-category-0').select_option('b')
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(), page.locator('#cp-status').inner_text()
                assert page.locator('#cp-master-0-2').input_value()=='2'
                assert page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.radioFoundry.systems[0].entries.find(e=>e.chan===101).cc')==0
                page.locator('.cp-site[data-site="2"]').uncheck()
                values=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.contacts.map(c=>c.dmr.number)')
                assert 164 not in values
                page.locator('.cp-site[data-site="2"]').check()
                page.locator('#cp-name-0').fill('Nome prova')
                page.locator('#cp-role-0-1-0').select_option('traffic')
                page.locator('#cp-tx-0-1-0').fill('410.10000')
                assert page.locator('#cp-weak-identifiers').is_visible()
                assert not page.locator('#cp-weak-identifiers').is_checked()
                edited=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.radioFoundry.systems[0]')
                assert edited['name']=='Nome prova'
                assert any(not e['control'] and e['txHz']=='410.10000 MHz' for e in edited['entries'])
                assert all(float(e['txHz'].split()[0])>0 for e in edited['entries'])
                # Add a new editable row and interpolate its missing RX/TX locally.
                page.locator('#cp-add-site-0').select_option('1')
                page.locator('#cp-add-row-0').click()
                manual=page.locator('[data-row-id="manual:1"].cp-row-select').locator('xpath=ancestor::tr')
                manual.locator('.cp-channel').fill('151')
                page.locator('#cp-plan-first-0').fill('1')
                page.locator('#cp-plan-base-0').fill('420.00000')
                page.locator('#cp-plan-step-0').select_option('12.5')
                observed_rx=page.locator('#cp-rx-0-1-0').input_value()
                page.locator('#cp-plan-apply-0').click()
                assert float(manual.locator('.cp-rx').input_value())==421.875
                assert float(manual.locator('.cp-tx').input_value())==421.875
                assert page.locator('#cp-rx-0-1-0').input_value()==observed_rx
                manual.locator('.cp-row-select').check()
                assert page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).ready')
                assert page.evaluate('codeplugSelection()[0].interpolation.origin')=='manual_interpolation'
                manual.locator('.cp-row-select').uncheck()
                with page.expect_download() as downloaded:page.locator('#cp-yaml').click()
                downloaded.value.save_as(out/'RadioFoundry_RX.yaml')
                assert 'transmit: false' in (out/'RadioFoundry_RX.yaml').read_text()
                with page.expect_download() as downloaded:page.locator('#cp-bundle').click()
                downloaded.value.save_as(out/'Codeplug.zip')
                with zipfile.ZipFile(out/'Codeplug.zip') as archive:
                    assert archive.testzip() is None
                    assert 'RadioFoundry_RX.yaml' in archive.namelist()
                    assert len(json.loads(archive.read('Network_Profile.json'))['networks'])==1
                    assert json.loads(archive.read('Network_Profile.json'))['selection'][0]['siteColorCodes']==[{'site':1,'colorCode':0}]
                # Base files stay local. Preview and exports must preserve the
                # existing channel and keep its TG separate from additions.
                post_count=len(posts)
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.yaml'))
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base pronta")')
                assert len(posts)==post_count
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text(),page.locator('#cp-merge-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#cp-merge-download').click()
                downloaded.value.save_as(out/'Merged.yaml')
                merged_text=(out/'Merged.yaml').read_text()
                assert 'BASE_PRIVATE_MARKER_XYZ' in merged_text
                assert 'Existing channel' in merged_text
                assert page.evaluate('(s)=>DMRMerge.loadBase("merged.yaml",new TextEncoder().encode(s)).summary.channels',merged_text)==1+page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.channels.length')
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.bin'))
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base pronta")')
                assert 'BIN' in page.locator('#cp-base-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#cp-merge-download').click()
                downloaded.value.save_as(out/'Merged.bin')
                assert (out/'Merged.bin').read_bytes()[0x11000:0x11000+len(b'BASE_PRIVATE_MARKER_XYZ')]==b'BASE_PRIVATE_MARKER_XYZ'
                with page.expect_download() as downloaded:page.locator('#cp-merge-bundle').click()
                downloaded.value.save_as(out/'Merged.zip')
                with zipfile.ZipFile(out/'Merged.zip') as archive:
                    assert archive.testzip() is None
                    assert archive.read('DMRAnalyzer_Codeplug_unito.bin')==(out/'Merged.bin').read_bytes()
                    audit=json.loads(archive.read('Fusione.json'))
                    assert audit['before']['channels']==1
                    assert audit['after']['channels']==audit['before']['channels']+audit['added']['channels']
                    assert 'BASE_PRIVATE_MARKER_XYZ' not in archive.read('Fusione.json').decode()
                    native=json.loads(archive.read('backup.json'))
                    assert native['format']=='rfoundry-backup/1' and native['codeplug_only']
                    assert native['parts'][0]['size']==len((out/'Merged.bin').read_bytes())
                assert len(posts)==post_count
                with page.expect_download() as downloaded:page.locator('#save-html').click()
                downloaded.value.save_as(out/'Merge_offline.html')
                assert 'BASE_PRIVATE_MARKER_XYZ' not in (out/'Merge_offline.html').read_text()
                page.goto((out/'Merge_offline.html').resolve().as_uri())
                assert page.locator('#cp-name-0').input_value()=='Nome prova'
                restored_manual=page.locator('[data-row-id="manual:1"].cp-row-select').locator('xpath=ancestor::tr')
                assert float(restored_manual.locator('.cp-rx').input_value())==421.875
                assert page.locator('#cp-role-0-1-0').input_value()=='traffic'
                assert page.locator('#cp-tx-0-1-0').input_value()=='410.10000'
                assert page.locator('#cp-merge-download').is_disabled()
                assert 'Nessun codeplug base' in page.locator('#cp-base-status').inner_text()
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.yaml'))
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base pronta")')
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text()
                page.locator('#cp-base-clear').click()
                assert page.locator('#cp-merge-download').is_disabled()
                page.locator('#cp-base-file').set_input_files({'name':'bad.yaml','mimeType':'text/yaml','buffer':b'not: [valid'})
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base non caricata")')
                assert page.locator('#cp-merge-download').is_disabled()
                page.locator('#cp-base-clear').click()
                page.screenshot(path=str(out / "report-desktop.png"), full_page=True)
                downloads = [("[data-download='Rete.txt']","Rete.txt"),("[data-download='Siti.csv']","Siti.csv"),
                             ("[data-download='Neighbor.csv']","Neighbor.csv"),("[data-download='Canali.csv']","Canali.csv"),
                             ("[data-download='Radio_ID.csv']","Radio_ID.csv"),("[data-download='Talkgroup.csv']","Talkgroup.csv"),
                             ("[data-download='Destinazioni.csv']","Destinazioni.csv"),("[data-download='Evidenze.json']","Evidenze.json"),
                             ("#save-html","Report.html"),("#save-zip","Rapporto.zip")]
                for selector, name in downloads:
                    # Exercise separate user actions, not an instantaneous burst
                    # of >10 Blob downloads throttled by Chromium's renderer.
                    page.wait_for_timeout(250)
                    print('Download check: '+name, flush=True)
                    try:
                        with page.expect_download() as downloaded:
                            page.locator(selector).click()
                    except Exception as error:
                        raise RuntimeError(f'Download failed: {name}; browser errors: {errors}') from error
                    downloaded.value.save_as(out / name)
                assert json.loads((out / "Evidenze.json").read_text())["summary"]["sites"] == 4
                with zipfile.ZipFile(out / "Rapporto.zip") as z:
                    assert z.testzip() is None
                    assert len(z.namelist()) == 10
                    assert json.loads(z.read("Evidenze.json"))["summary"]["edges"] == 9
                page.goto((out / "Report.html").resolve().as_uri())
                page.wait_for_selector("#sites tr")
                assert page.locator("#sites tr").count() == 4
                assert page.locator("#new-analysis").is_hidden()
                assert page.locator('#cp-master-0-1').input_value()=='0'
                assert page.locator('#cp-par-0').input_value()=='3'
                assert page.locator('#cp-category-0').input_value()=='b'
                page.locator('#cp-provisional').check()
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(), page.locator('#cp-status').inner_text()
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
                assert page.locator('#cp-master-0-1').input_value()=='1'
                payload=page.locator('.cp-network').first.locator('.cp-lcn-cc[data-site="1"][data-channel="120"]')
                assert payload.input_value()==''
                page.locator('#cp-master-0-1').fill('9')
                assert payload.get_attribute('placeholder')=='Master 9'
                payload.fill('0')
                payload_row=payload.locator('xpath=ancestor::tr')
                payload_row.locator('.cp-channel').fill('121')
                payload_row.locator('.cp-rx').fill('450.36250')
                payload_row.locator('.cp-row-select').uncheck()
                assert not any(e['enabled'] for e in page.evaluate('codeplugSelection()[0].channelEdits') if e['id'].startswith('traffic:1:120:'))
                payload_row.locator('.cp-row-select').check()
                page.locator('#cp-select-0-2').uncheck()
                page.locator('#cp-provisional').check()
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(), page.locator('#cp-status').inner_text()
                entries=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.radioFoundry.systems[0].entries')
                assert next(e for e in entries if e['chan']==100)['cc']==9
                assert next(e for e in entries if e['chan']==121)['cc']==0
                assert next(e for e in entries if e['chan']==121)['rxHz']=='450.36250 MHz'
                with page.expect_download() as downloaded:page.locator('#cp-bundle').click()
                downloaded.value.save_as(out/'MOTOTRBO_CC.zip')
                with zipfile.ZipFile(out/'MOTOTRBO_CC.zip') as archive:
                    config=json.loads(archive.read('Network_Profile.json'))['selection'][0]
                    assert config['channelColorCodes']==[{'site':1,'channel':120,'rxHz':450350000,'colorCode':0}]
                    assert next(e for e in config['channelEdits'] if e['id'].startswith('traffic:1:120:'))=={'id':'traffic:1:120:450350000','enabled':True,'channel':121,'rxHz':450362500,'txHz':450362500,'control':False,'colorCode':0}
                with page.expect_download() as downloaded:page.locator('#save-html').click()
                downloaded.value.save_as(out/'Manual_LCN.html')
                mototrbo_report=page.url
                page.goto((out/'Manual_LCN.html').resolve().as_uri())
                restored=page.locator('.cp-lcn-cc[data-site="1"][data-channel="120"]').first.locator('xpath=ancestor::tr')
                assert restored.locator('.cp-channel').input_value()=='121'
                assert restored.locator('.cp-rx').input_value()=='450.36250'
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(), page.locator('#cp-status').inner_text()
                page.goto(mototrbo_report)
                page.locator("#network").select_option("CONNECT_PLUS:12")
                assert page.locator('#sites tr').count() == 3
                assert '30' in page.locator('#traffic').inner_text()
                assert '15' in page.locator('#traffic').inner_text()
                cap_key = page.evaluate("REPORT.data.networks.find(n=>n.protocol==='CAPACITY_PLUS').key")
                page.locator("#network").select_option(cap_key)
                assert 'Gruppo' in page.locator('#title').inner_text()
                # Incomplete Capacity Plus rows are editable and selectable in
                # JSON, without bypassing the Tier III export restriction.
                cap_index=page.evaluate('CP.networks.findIndex(n=>n.key===document.getElementById("network").value)')
                for c in page.locator('.cp-net').all():c.uncheck()
                page.locator('#cp-net-'+str(cap_index)).check()
                cap_box=page.locator('.cp-network').nth(cap_index)
                assert cap_box.locator('[id^=cp-par-],[id^=cp-category-]').count()==0
                assert cap_box.locator('.cp-slots').count()>0
                connect_index=page.evaluate('CP.networks.findIndex(n=>n.protocol==="CONNECT_PLUS")')
                assert page.locator('.cp-network').nth(connect_index).locator('[id^=cp-par-],[id^=cp-category-]').count()==0
                assert 'Portante ricevuta' in cap_box.inner_text()
                assert 'Master / controllo' not in cap_box.inner_text()
                assert page.locator('#cp-yaml').is_enabled()
                assert 'DMR convenzionali RX' in page.locator('#cp-export-help').inner_text()
                for c in cap_box.locator('.cp-row-select').all():c.uncheck()
                cap_row=cap_box.locator('.cp-channel').first.locator('xpath=ancestor::tr')
                cap_row.locator('.cp-channel').fill('7')
                cap_row.locator('.cp-rx').fill('462.22500')
                cap_row.locator('.cp-row-select').check()
                cap_row.locator('.cp-slots').select_option('2')
                for c in cap_box.locator('.cp-lcn-cc').all():c.locator('xpath=ancestor::tr').locator('.cp-row-select').uncheck()
                traffic_rows=cap_box.locator('tbody tr').filter(has=page.locator('.cp-lcn-cc'))
                assert traffic_rows.count()>0
                traffic_rows.first.locator('.cp-channel').fill('8')
                traffic_rows.first.locator('.cp-rx').fill('462.23750')
                traffic_rows.first.locator('.cp-row-select').check()
                page.locator('#cp-provisional').check()
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(), page.locator('#cp-status').inner_text()
                assert 'DMR convenzionale' in page.locator('#cp-status').inner_text()
                conv=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document')
                assert conv['radioFoundry']['systems']==[]
                assert len(conv['zones'])==1 and len(conv['channels'])==3
                assert len(conv['groupLists'])==1 and len(conv['groupLists'][0]['contacts'])==2
                assert all(c['dmr']['rxOnly'] and c['dmr']['contact'] and c['dmr']['groupList'] for c in conv['channels'])
                assert 'Codeplug da completare' not in page.locator('#cp-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#cp-profile').click()
                downloaded.value.save_as(out/'Capacity_Plus_Manual.json')
                selection=json.loads((out/'Capacity_Plus_Manual.json').read_text())['selection'][0]
                assert any(r['enabled'] and r['channel']==8 and r['rxHz']==462237500 for r in selection['channelEdits'])
                assert 'par' not in selection and 'category' not in selection
                assert cap_box.locator('.cp-role').count()>0
                with page.expect_download() as downloaded:page.locator('#cp-trunk-catalog').click()
                downloaded.value.save_as(out/'Trunk_Networks.json')
                trunk=json.loads((out/'Trunk_Networks.json').read_text())['networks'][0]
                assert trunk['protocol']=='CAPACITY_PLUS' and trunk['numbering']=='LCN' and trunk['native_numbering']=='LSN'
                assert trunk['network_id'] is None and trunk['identity_scope']=='capture_group'
                assert not trunk['target']['native_trunk_supported']
                assert any(e['channel']==7 and e['role']=='reference' for e in trunk['entries'])
                assert any(e['channel']==8 and e['rx_hz']==462237500 for e in trunk['entries'])

                with page.expect_download() as downloaded:page.locator('#cp-bundle').click()
                downloaded.value.save_as(out/'Capacity_Plus_Profiles.zip')
                with zipfile.ZipFile(out/'Capacity_Plus_Profiles.zip') as archive:
                    assert 'RadioFoundry_RX.yaml' in archive.namelist()
                    assert 'DMR convenzionale RX' in archive.read('LEGGIMI.txt').decode()
                    assert json.loads(archive.read('Verifica.json'))['audit'][0]['mode']=='conventional'
                    assert json.loads(archive.read('Trunk_Networks.json'))['networks'][0]['protocol']=='CAPACITY_PLUS'
                    assert json.loads(archive.read('Network_Profile.json'))['selection'][0]==selection
                # Tier III and conventional fallback can share a codeplug while
                # remaining separate network scopes.
                page.locator('#cp-net-0').check()
                assert page.locator('#cp-yaml').is_enabled()
                page.locator('#cp-net-'+str(cap_index)).uncheck()
                assert page.locator('#cp-yaml').is_enabled()
                page.locator('#cp-net-0').uncheck()
                assert page.locator('#cp-yaml').is_disabled()
                page.locator('#cp-net-'+str(cap_index)).check()
                with page.expect_download() as downloaded:page.locator('#save-html').click()
                downloaded.value.save_as(out/'Capacity_Plus_Offline.html')
                current_report=page.url
                page.goto((out/'Capacity_Plus_Offline.html').resolve().as_uri())
                assert page.locator('#cp-yaml').is_enabled()
                assert page.locator('#cp-slots-'+str(cap_index)+'-1-0').input_value()=='2'
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(), page.locator('#cp-status').inner_text()
                assert page.locator('#cp-channel-'+str(cap_index)+'-1-0').input_value()=='7'
                assert 'Capacity Plus' in page.locator('#cp-export-help').inner_text()
                page.goto(current_report)
                page.locator('#network').select_option(cap_key)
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
                # Experimental native Capacity Plus keeps protocol and rest mapping.
                page.goto((out/'Capacity_Plus_Offline.html').resolve().as_uri())
                for c in page.locator('.cp-net').all():c.uncheck()
                page.locator('#cp-net-'+str(cap_index)).check()
                page.locator('#cp-motorola-'+str(cap_index)).select_option('experimental')
                assert page.locator('.cp-network').nth(cap_index).locator('.cp-slots').count()==0
                page.locator('#cp-preview').click()
                assert 'Codeplug RX pronto' in page.locator('#cp-status').inner_text(),page.locator('#cp-status').inner_text()
                cap_native=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document')
                assert len(cap_native['radioFoundry']['systems'])==1
                cap_system=cap_native['radioFoundry']['systems'][0]
                assert cap_system['settings']['capPlus'] and not cap_system['settings']['capPlusTx']
                assert not cap_system['settings']['dialGroups'] and cap_system['settings']['noRoaming']
                assert {e['chan'] for e in cap_system['entries']}=={7,8}
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.bin'))
                page.wait_for_function("document.getElementById('cp-base-status').textContent.includes('Base pronta')")
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#cp-merge-download').click()
                downloaded.value.save_as(out/'Capacity_Plus_Native.bin')
                assert (out/'Capacity_Plus_Native.bin').stat().st_size>1000000
                with page.expect_download() as downloaded:page.locator('#save-html').click()
                downloaded.value.save_as(out/'Capacity_Plus_Native.html')
                page.goto((out/'Capacity_Plus_Native.html').resolve().as_uri())
                assert page.locator('#cp-motorola-'+str(cap_index)).input_value()=='experimental'
                page.locator('#cp-preview').click()
                assert 'Codeplug RX pronto' in page.locator('#cp-status').inner_text()
                page.goto(address)
                text='TIMESTAMP,EVENT,PROTOCOL,FROM,TO,EVENT_ID\n'+''.join(f'2026:01:01:12:00:00,Group Call,DMR,{2000+i},{40+i%3},event{i}\n' for i in range(120))
                archive_bytes=io.BytesIO()
                with zipfile.ZipFile(archive_bytes,'w') as archive:
                    archive.writestr('only_events.log',text)
                    for i in range(20):archive.writestr(f'empty{i}.log','TIMESTAMP,EVENT,PROTOCOL,FROM,TO,EVENT_ID\n')
                page.locator('#capture-file').set_input_files({'name':'only_events.zip','mimeType':'application/zip','buffer':archive_bytes.getvalue()})
                page.locator('summary').click()
                page.locator('#source-bindings').fill('only_events.log;HUGE:1;6')
                # Non-Latin labels must survive the HTTP options header too.
                page.locator('#all-calls').fill('HUGE:1;40;Generale 日本')
                page.locator('#analyze').click()
                page.wait_for_url('**/reports/*.html',timeout=30000)
                assert 'dichiarata' in page.locator('#title').inner_text()
                assert page.locator('#sites tr').count()==0
                assert page.locator('#identifier-table tbody tr').count()==50
                assert page.locator('#identifier-table').evaluate('e=>e.classList.contains("records-scroll")&&e.scrollHeight>e.clientHeight')
                capture_box=page.locator('#captures').locator('..').locator('..')
                assert capture_box.evaluate('e=>e.classList.contains("records-scroll")&&e.scrollHeight>e.clientHeight')
                page.evaluate('window.scrollTestRow=document.getElementById("captures").lastElementChild;scrollTestRow.remove();updateRecordLimits()')
                assert not capture_box.evaluate('e=>e.classList.contains("records-scroll")')
                page.evaluate('document.getElementById("captures").append(scrollTestRow);updateRecordLimits()')
                assert capture_box.evaluate('e=>e.classList.contains("records-scroll")')
                page.locator('#identifier-next').click()
                assert '2 /' in page.locator('#identifier-page').inner_text()
                page.locator('#identifier-site').select_option('6')
                page.locator('#identifier-kind').select_option('all_call')
                assert page.locator('#identifier-table tbody tr').count()==1
                assert '日本' in page.locator('#identifier-table').inner_text()
                assert not page.locator('#identifier-table').evaluate('e=>e.classList.contains("records-scroll")')
                with page.expect_download() as downloaded:page.locator('#identifier-csv').click()
                downloaded.value.save_as(out/'Identificativi_vista.csv')
                assert len((out/'Identificativi_vista.csv').read_text(encoding='utf-8-sig').splitlines())==2
                assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'inventory mobile overflow'
                # RAS identity comes from CRC8 SLC; review candidate map and merge a subset.
                page.goto(address)
                page.locator('#capture-file').set_input_files(str(out/'synthetic.zip'))
                page.locator('#analyze').click();page.wait_for_url('**/reports/*.html',timeout=30000)
                assert page.evaluate('CP.networks[0].key')=='SMALL:9'
                assert page.locator('#sites tr').count()==5
                assert 'RAS' in page.locator('#warnings').inner_text()
                assert '1 reti Tier III' in page.locator('#input-name').inner_text()
                assert page.evaluate('REPORT.data.summary.tier3_sites')==5
                for c in page.locator('.cp-row-select').all():c.uncheck()
                page.locator('#cp-select-0-2').check()
                page.locator('#cp-select-0-11').check()
                page.locator('#cp-provisional').check()
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text()
                selected=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.radioFoundry.systems[0]')
                assert selected['settings']['category']=='a'
                assert len(selected['entries'])==6
                assert all(float(e['txHz'].split()[0])>0 for e in selected['entries'])
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.bin'))
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base pronta")')
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text()
                # Every known/candidate row can fit one fixed-plan system;
                # explicit partitions remain a separate manual switching option.
                box=page.locator('.cp-network').first
                for tr in box.locator('tbody tr').all():
                    if tr.locator('.cp-channel').count() and tr.locator('.cp-channel').input_value() and tr.locator('.cp-rx').input_value():
                        tr.locator('.cp-row-select').check()
                page.locator('#cp-strategy-0').select_option('plan')
                page.locator('#cp-sites-policy-0').select_option('any')
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(),page.locator('#cp-status').inner_text()
                plan=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions())')
                assert len(plan['document']['radioFoundry']['systems'])==1
                assert plan['document']['radioFoundry']['systems'][0]['settings']['sites']==[]
                assert plan['document']['radioFoundry']['systems'][0]['settings']['planBaseHz'].endswith(' MHz')
                assert len(plan['audit'][0]['profiles'][0]['covered'])>0
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text()
                # Complete native-editor tables keep >8 LCN in one system,
                # while the runtime warning and all call/plan fields stay explicit.
                page.locator('#cp-strategy-0').select_option('full')
                changed_roles=[]
                for tr in box.locator('tbody tr').all():
                    roles=tr.locator('.cp-role')
                    if roles.count() and roles.input_value()=='traffic' and tr.locator('.cp-row-select').is_checked():
                        changed_roles.append(roles.get_attribute('id'));roles.select_option('control')
                        if len(changed_roles)==2:break
                assert len(changed_roles)==2

                page.locator('#cp-call-emergencyAny-0').uncheck()
                page.locator('#cp-plan-no-learn-0').check()
                page.locator('#cp-preview').click()
                assert 'valido per editor' in page.locator('#cp-status').inner_text()
                full=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions())')
                assert full['ready'] and not full['runtime_table_complete']
                assert not full['runtime_controls_complete']
                assert len([e for e in full['document']['radioFoundry']['systems'][0]['entries'] if e['control']])>4
                assert len(full['document']['radioFoundry']['systems'])==1
                fs=full['document']['radioFoundry']['systems'][0]
                assert len(fs['entries'])>8 and fs['settings']['planNoLearn']
                assert fs['settings']['allCalls'] and fs['settings']['privateCalls'] and fs['settings']['followAll']
                assert not fs['settings']['emergencyAny']
                assert 'primo LCN' in page.locator('#cp-status').inner_text()
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito valido per editor' in page.locator('#cp-merge-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#save-html').click()
                downloaded.value.save_as(out/'Full_table_offline.html')
                page.goto((out/'Full_table_offline.html').resolve().as_uri())
                assert page.locator('#cp-strategy-0').input_value()=='full'
                assert not page.locator('#cp-call-emergencyAny-0').is_checked()
                assert page.locator('#cp-plan-no-learn-0').is_checked()
                page.locator('#cp-preview').click()
                assert 'valido per editor' in page.locator('#cp-status').inner_text()
                # Reload the base: offline reports deliberately do not embed it.
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.bin'))
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base pronta")')
                for role_id in changed_roles:page.locator('#'+role_id).select_option('traffic')
                page.locator('#cp-plan-no-learn-0').uncheck()
                page.locator('#cp-strategy-0').select_option('split')
                page.locator('#cp-preview').click()
                split=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions())')
                assert split['ready'],split['errors']
                assert len(split['document']['radioFoundry']['systems'])>1
                assert len(split['document']['zones'])==1 and len(split['document']['groupLists'])==1
                assert 'passaggio manuale' in page.locator('#cp-status').inner_text()
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text(),page.locator('#cp-merge-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#save-html').click()
                downloaded.value.save_as(out/'Partition_offline.html')
                page.goto((out/'Partition_offline.html').resolve().as_uri())
                assert page.locator('#cp-strategy-0').input_value()=='split'
                assert page.locator('#cp-sites-policy-0').input_value()=='any'
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text()
                assert page.locator('#cp-merge-download').is_disabled()
                # Cross-file RAS support must survive the UI and actual codeplug
                # generation, while retaining both literal source references.
                page.goto(address)
                page.locator('#capture-file').set_input_files(str(out/'correlated.zip'))
                page.locator('#analyze').click();page.wait_for_url('**/reports/*.html',timeout=30000)
                tg=page.evaluate('REPORT.data.networks[0].census.all.find(r=>r.kind===\'talkgroup\'&&r.id===77)')
                assert tg['evidence_level']=='ras_payload_correlated' and tg['export_default']
                page.locator('#identifier-kind').select_option('talkgroup')
                page.locator('#identifier-search').fill('77')
                page.locator('#identifier-table tbody tr').click()
                assert 'Payload correlato' in page.locator('#identifier-detail').inner_text()
                assert 'Annuncio RAS della rete' in page.locator('#identifier-detail').inner_text()
                assert page.evaluate('CP.networks[0].talkgroups.find(r=>r.id===77).export_default')
                page.locator('#cp-channel-0-2-0').fill('3')
                page.locator('#cp-provisional').check()
                page.locator('#cp-preview').click()
                assert 'pronto' in page.locator('#cp-status').inner_text(),page.locator('#cp-status').inner_text()
                proposed=page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.contacts')
                assert any(c['dmr']['number']==77 for c in proposed)
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.bin'))
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base pronta")')
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text()

                # Tier II is a per-carrier scope; equal TG numbers never join carriers.
                page.goto(address)
                tier2=io.BytesIO()
                with zipfile.ZipFile(tier2,'w') as archive:
                    for hz,cc in ((446006250,1),(446018750,7)):
                        archive.writestr(f'capture_{hz}_Hz.log','\n'.join([f'20260101 120000,PASSED,CC:{cc} VOICE HEADER FLC GROUP VOICE CHANNEL USER FM:1234 TO:88']*4))
                page.locator('#capture-file').set_input_files({'name':'tier2.zip','mimeType':'application/zip','buffer':tier2.getvalue()})
                page.locator('#analyze').click();page.wait_for_url('**/reports/*.html',timeout=30000)
                assert 'Portante' in page.locator('#title').inner_text()
                assert '2 portanti locali candidate' in page.locator('#input-name').inner_text()
                assert 'portante locale candidata' in page.locator('#metrics').inner_text()
                assert page.evaluate("CP.networks.every(n=>n.protocol==='TIER_II'&&n.network_id===null)")
                for c in page.locator('.cp-net').all():c.check()
                assert page.evaluate('DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions()).document.channels.length')==4
                page.locator('#cp-base-file').set_input_files(str(out/'synthetic_base.bin'))
                page.wait_for_function('document.getElementById("cp-base-status").textContent.includes("Base pronta")')
                page.locator('#cp-merge-preview').click()
                assert 'Codeplug unito pronto' in page.locator('#cp-merge-status').inner_text()
                # TETRA retains LA/carrier identities and the 6-bit Color Code.
                page.set_viewport_size({'width':1360,'height':1000})
                page.goto(address)
                page.locator('#demo-tetra').click()
                page.wait_for_function("document.getElementById('file-name').textContent.includes('tetra_demo.zip')")
                page.locator('#analyze').click();page.wait_for_url('**/reports/*.html',timeout=30000)
                assert 'MCC 222 / MNC 24' in page.locator('#title').inner_text()
                assert page.locator('#sites tr').count()==3
                assert page.locator('#tetra-panel').is_visible()
                assert '32' in page.locator('#sites').inner_text()
                assert 'LA 101' in page.locator('#sites').inner_text()
                page.locator('#focus').select_option('1')
                assert 'cell locale' in page.locator('#detail').inner_text().lower()
                assert 'CRC TETRA non ricalcolato' in page.locator('#detail').inner_text()
                assert 'PASSED' in page.locator('#matrix-note').inner_text()
                assert page.locator('#cp-yaml').is_disabled()
                assert page.locator('.cp-channel').count()==0
                page.locator('#identifier-kind').select_option('talkgroup')
                assert '88' in page.locator('#identifier-table').inner_text()
                page.locator('#identifier-site').select_option('1')
                assert page.locator('#identifier-table tbody tr').count()==1
                with page.expect_download() as downloaded:page.locator('[data-download="TETRA_Neighbor.csv"]').click()
                downloaded.value.save_as(str(out/'tetra-neighbor.csv'))
                assert 'CELL_locale_sorgente' in (out/'tetra-neighbor.csv').read_text(encoding='utf-8-sig')
                with page.expect_download() as downloaded:page.locator('#save-zip').click()
                downloaded.value.save_as(str(out/'tetra-report.zip'))
                with zipfile.ZipFile(out/'tetra-report.zip') as z:
                    assert z.testzip() is None
                    assert 'TETRA_Celle.csv' in z.namelist()
                # M17Forge TETRA native memories and append-only BIN merge.
                assert page.locator('#tetra-codeplug-panel').is_visible()
                assert page.locator('#tetra-memories input[type=checkbox]:checked').count()==2
                page.locator('#tetra-memories input[type=text]').first.fill('NET24 LA101')
                page.locator('#tetra-preview').click()
                assert 'Codeplug TETRA pronto' in page.locator('#tetra-status').inner_text()
                assert '0 memorie base + 2 nuove' in page.locator('#tetra-status').inner_text()
                count_posts=len(posts)
                page.locator('#tetra-base-file').set_input_files(str(out/'synthetic_base.bin'))
                page.wait_for_function("document.getElementById('tetra-base-status').textContent.includes('Base pronta')")
                assert len(posts)==count_posts
                page.locator('#tetra-preview').click()
                assert '0 memorie base + 2 nuove' in page.locator('#tetra-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#tetra-bin').click()
                downloaded.value.save_as(str(out/'tetra-merged.bin'))
                page.locator('#tetra-base-file').set_input_files(str(out/'tetra-merged.bin'))
                page.wait_for_function("document.getElementById('tetra-base-status').textContent.includes('2 memorie TETRA occupate')")
                page.locator('#tetra-preview').click()
                assert '2 memorie base + 2 nuove = 4' in page.locator('#tetra-status').inner_text()
                with page.expect_download() as downloaded:page.locator('#tetra-bundle').click()
                downloaded.value.save_as(str(out/'tetra-codeplug.zip'))
                with zipfile.ZipFile(out/'tetra-codeplug.zip') as z:
                    assert z.testzip() is None
                    assert 'backup.json' in z.namelist()
                    audit=json.loads(z.read('TETRA_Verifica.json'))
                    assert audit['base_records_preserved'] and audit['after']==4
                    assert audit['added'][0]['name'].endswith('~2')
                assert len(posts)==count_posts
                page.screenshot(path=str(out/'tetra-desktop.png'),full_page=True)
                with page.expect_download() as downloaded:page.locator('#save-html').click()
                downloaded.value.save_as(str(out/'tetra-offline.html'))
                page.goto((out/'tetra-offline.html').as_uri())
                assert 'MCC 222 / MNC 24' in page.locator('#title').inner_text()
                assert page.locator('#tetra-panel').is_visible()
                assert page.locator('#tetra-memories tr').count()==3
                assert page.locator('#tetra-memories input[type=text]').first.input_value()=='NET24 LA101'
                assert 'Nessuna base' in page.locator('#tetra-base-status').inner_text()
                page.set_viewport_size({'width':390,'height':844})
                assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth+1')
                page.screenshot(path=str(out/'tetra-mobile.png'),full_page=True)
                assert not errors, errors
                browser.close()
            print("Browser check passed: upload, topology and identifier filters, ALL/site, custom All Call, Unicode, pagination, downloads, ZIP CRC, offline HTML and mobile layout.")
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
