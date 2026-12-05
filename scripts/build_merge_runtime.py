"""Rebuild the offline merge codec using pinned MIT RadioFoundry sources and esbuild.
Usage: python scripts/build_merge_runtime.py /path/to/RadioFoundry
Development only: Node/npm required. End users need only Python and a browser.
"""
import pathlib, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parents[1]
REF = '72242ab0cea6bb463863e0fa5aa0bb4f8187b548'
source = pathlib.Path(sys.argv[1]).resolve()
actual = subprocess.check_output(['git','-C',str(source),'rev-parse','HEAD'],text=True).strip()
if actual != REF:
    raise SystemExit('RadioFoundry reference must be '+REF)
subprocess.run(['npx','--yes','esbuild@0.25.12',str(ROOT/'scripts/merge/entry.js'),
                '--bundle','--platform=browser','--format=iife','--global-name=DMRMerge',
                '--minify','--legal-comments=inline','--target=es2020',
                '--alias:@radiofoundry='+str(source/'site/static/js'),
                '--banner:js=/* DMRAnalyzer merge runtime; RadioFoundry '+REF+'.\n'+(source/'LICENSE').read_text()+' */',
                '--footer:js=globalThis.DMRMerge=DMRMerge;',
                '--outfile='+str(ROOT/'dmranalyzer/web/merge-runtime.js')],check=True,cwd=ROOT)
