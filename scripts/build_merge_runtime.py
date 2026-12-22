"""Rebuild the offline merge codec using pinned MIT RadioFoundry sources and esbuild.
Usage: python scripts/build_merge_runtime.py /path/to/RadioFoundry
Development only: Node/npm required. End users need only Python and a browser.
"""
import pathlib, subprocess, sys, shutil, tempfile
ROOT = pathlib.Path(__file__).resolve().parents[1]
REF = '72242ab0cea6bb463863e0fa5aa0bb4f8187b548'
source = pathlib.Path(sys.argv[1]).resolve()
actual = subprocess.check_output(['git','-C',str(source),'rev-parse','HEAD'],text=True).strip()
if actual != REF:
    raise SystemExit('RadioFoundry reference must be '+REF)
# Extend the MIT codec with documented experimental ABI bits; no firmware
# implementation is imported from Capsule/DM32-nxdn-p25. The source checkout stays clean.
temp = tempfile.TemporaryDirectory(prefix='dmra-codec-')
codec = pathlib.Path(temp.name)/'js'
shutil.copytree(source/'site/static/js', codec)
module = codec/'codeplug/mode_t3.js'
text = module.read_text()
text = text.replace('export const OPTS = {', 'export const OPTS = {\n capPlus: 0x4000, capPlusTx: 0x0800, dialGroups: 0x2000,', 1)
module.write_text(text)
subprocess.run(['npx','--yes','esbuild@0.25.12',str(ROOT/'scripts/merge/entry.js'),
                '--bundle','--platform=browser','--format=iife','--global-name=DMRMerge',
                '--minify','--legal-comments=inline','--target=es2020',
                '--alias:@radiofoundry='+str(codec),
                '--banner:js=/* DMRAnalyzer merge runtime; RadioFoundry '+REF+'.\n'+(source/'LICENSE').read_text()+' */',
                '--footer:js=globalThis.DMRMerge=DMRMerge;',
                '--outfile='+str(ROOT/'dmranalyzer/web/merge-runtime.js')],check=True,cwd=ROOT)

temp.cleanup()
