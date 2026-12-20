"""Loopback-only UI and upload endpoint, using the Python standard library."""

from __future__ import annotations

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import pathlib
import tempfile
import threading
import urllib.parse
import uuid
import webbrowser
import zipfile

from . import __version__
from .analyzer import AnalysisError, MAX_UPLOAD, analyze
from .reports import WEB, render_report, write_bundle


class AnalyzerServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, directory):
        self.directory = pathlib.Path(directory)
        self.analysis_lock = threading.Lock()
        super().__init__(address, Handler)


class Handler(BaseHTTPRequestHandler):
    server_version = "DMRAnalyzer/" + __version__

    def log_message(self, fmt, *args):
        # Avoid echoing raw uploaded filenames or payloads into a terminal.
        if args and str(args[0]).startswith('"POST'):
            return
        super().log_message(fmt, *args)

    def send_data(self, code, body, content_type="application/json; charset=utf-8"):
        if isinstance(body, dict):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def allowed_origin(self):
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        expected = {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
        return host in expected and (not origin or origin == "http://" + host)

    def do_GET(self):
        if not self.allowed_origin():
            self.send_data(403, {"error": "Origine non consentita."})
            return
        path = urllib.parse.urlsplit(self.path).path
        assets = {"/": ("index.html", "text/html; charset=utf-8"), "/app.js": ("app.js", "text/javascript; charset=utf-8"), "/style.css": ("style.css", "text/css; charset=utf-8")}
        if path in assets:
            name, mime = assets[path]
            self.send_data(200, (WEB / name).read_bytes(), mime)
        elif path.startswith("/reports/") and path.endswith(".html"):
            report_id = path.removeprefix("/reports/").removesuffix(".html")
            try:
                if str(uuid.UUID(report_id)) != report_id:
                    raise ValueError()
                report = self.server.directory / (report_id + ".html")
                self.send_data(200, report.read_bytes(), "text/html; charset=utf-8")
            except (ValueError, FileNotFoundError):
                self.send_data(404, {"error": "Rapporto non disponibile: ripeti l'analisi."})
        elif path == "/health":
            self.send_data(200, {"version": __version__, "status": "ok"})
        elif path in ("/demo.zip", "/demo-mototrbo.zip", "/demo-tetra.zip"):
            from .demo import make_demo, make_motorola_demo, make_tetra_demo
            self.send_data(200, make_tetra_demo() if path == "/demo-tetra.zip" else make_demo() if path == "/demo.zip" else make_motorola_demo(), "application/zip")
        else:
            self.send_data(404, {"error": "Pagina non trovata."})

    def do_POST(self):
        if self.path != "/api/analyze" or not self.allowed_origin():
            self.send_data(403, {"error": "Richiesta non consentita."})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_UPLOAD:
                self.close_connection = True
                self.send_data(413, {"error": "Seleziona un file fino a 128 MiB. Per log grandi usa uno ZIP."})
                return
            options = json.loads(self.headers.get("X-Analysis-Options", "{}"))
            if not isinstance(options, dict):
                raise ValueError()
            name = urllib.parse.unquote(self.headers.get("X-Upload-Name", "capture.zip"))
            if len(name) > 1024:
                raise ValueError()
        except (ValueError, json.JSONDecodeError):
            self.send_data(400, {"error": "Opzioni di analisi non valide."})
            return
        if not self.server.analysis_lock.acquire(blocking=False):
            self.close_connection = True
            self.send_data(409, {"error": "Un'analisi è già in corso. Attendi il completamento."})
            return
        try:
            with tempfile.TemporaryDirectory(prefix="dmranalyzer-input-") as temp:
                target = pathlib.Path(temp) / "upload.bin"
                remaining = length
                with target.open("wb") as stream:
                    while remaining:
                        chunk = self.rfile.read(min(1024 * 1024, remaining))
                        if not chunk:
                            raise AnalysisError("Caricamento interrotto.")
                        stream.write(chunk)
                        remaining -= len(chunk)
                data = analyze(target, options, upload_name=name)
                report_id = str(uuid.uuid4())
                report = self.server.directory / (report_id + ".html")
                report.write_text(render_report(data), encoding="utf-8")
                old = sorted(self.server.directory.glob("*.html"), key=lambda p: p.stat().st_mtime)
                for p in old[:-8]:
                    p.unlink(missing_ok=True)
                self.send_data(200, {"report_url": f"/reports/{report_id}.html", "summary": data["summary"]})
        except (AnalysisError, zipfile.BadZipFile, UnicodeError, EOFError) as error:
            self.send_data(400, {"error": str(error) or "Archivio danneggiato o formato non riconosciuto."})
        except Exception:
            self.send_data(500, {"error": "Analisi non completata. Verifica il file o riprova con una cattura più piccola."})
        finally:
            self.server.analysis_lock.release()


def main(argv=None):
    parser = argparse.ArgumentParser(description="DMRAnalyzer: analizzatore locale dei log SDRTrunk")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--analyze", type=pathlib.Path, help="Analizza senza aprire il server")
    parser.add_argument("--output", type=pathlib.Path, default=pathlib.Path("DMRAnalyzer-output"))
    parser.add_argument("--options", type=pathlib.Path, help="Opzioni JSON per l'analisi da terminale")
    args = parser.parse_args(argv)
    if args.analyze:
        try:
            options = json.loads(args.options.read_text(encoding="utf-8")) if args.options else {}
            data = analyze(args.analyze, options)
            write_bundle(data, args.output)
            print(f"Rapporto creato in {args.output.resolve()}")
            return 0
        except (AnalysisError, OSError, ValueError, zipfile.BadZipFile) as error:
            parser.exit(2, str(error) + "\n")
    with tempfile.TemporaryDirectory(prefix="dmranalyzer-reports-") as temp:
        try:
            server = AnalyzerServer(("127.0.0.1", args.port), temp)
        except OSError as error:
            parser.exit(2, f"Impossibile avviare il server: {error}. Prova --port 8766.\n")
        address = f"http://127.0.0.1:{server.server_port}"
        print(f"DMRAnalyzer {__version__} · {address}\nPremi Ctrl+C per terminare.")
        if not args.no_browser:
            threading.Timer(.3, lambda: webbrowser.open(address)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
    return 0
