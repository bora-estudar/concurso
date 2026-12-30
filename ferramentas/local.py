"""Abre o sistema neste computador, só em 127.0.0.1.

Serve a página (docs/) e imita, sobre a pasta dados/, a pequena parte da API do GitHub
que a página usa. Uso: python3 ferramentas/local.py [--porta 8700] [--usuario nome]
"""
import argparse, base64, getpass, hashlib, json, re, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CAMINHO = re.compile(r"(questoes/[\w.-]+\.json|progresso/[A-Za-z0-9-]+/\d{4}-\d\d\.jsonl)")
FIGURA = re.compile(r"figuras/[a-z0-9-]+\.webp")  # só leitura: o site não grava figuras
TRAVA = threading.Lock()


def sha(conteudo):
    return hashlib.sha1(b"blob %d\0" % len(conteudo) + conteudo).hexdigest()


class Pedido(SimpleHTTPRequestHandler):
    # Fixos: no Windows o registro pode dar outro tipo a .js, e o navegador recusaria a página.
    extensions_map = {
        ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
        ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".csv": "text/csv",
        ".woff2": "font/woff2", ".md": "text/plain",
    }

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(RAIZ / "docs"), **k)

    def arquivos(self):
        dados = self.server.dados
        for p in sorted(dados.rglob("*")):
            nome = p.relative_to(dados).as_posix()
            if (CAMINHO.fullmatch(nome) or FIGURA.fullmatch(nome)) and p.is_file() and not p.is_symlink():
                yield nome, p.read_bytes()

    def enviar(self, status, corpo, tipo="application/json"):
        corpo = corpo if isinstance(corpo, bytes) else json.dumps(corpo).encode()
        self.send_response(status)
        self.send_header("Content-Type", tipo + "; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def permitido(self):
        """Recusa páginas de outros sites que tentem falar com este endereço local."""
        porta = self.server.server_port
        hosts = {f"127.0.0.1:{porta}", f"localhost:{porta}"}
        origem = self.headers.get("Origin")
        if self.headers.get("Host") not in hosts or (origem and origem.removeprefix("http://") not in hosts):
            self.enviar(403, {"message": "origem recusada"})
        elif self.server.token and self.path.startswith("/api/") and self.headers.get("Authorization") != "Bearer " + self.server.token:
            self.enviar(401, {"message": "chave recusada"})
        else:
            return True

    def do_HEAD(self):
        if self.permitido():
            super().do_HEAD()

    def do_GET(self):
        if not self.permitido():
            return
        if not self.path.startswith("/api/"):
            return super().do_GET()
        if self.path == "/api/user":
            return self.enviar(200, {"login": self.server.usuario})
        if "/git/trees/main" in self.path:
            with TRAVA:
                itens = [{"path": n, "type": "blob", "sha": sha(c), "size": len(c)} for n, c in self.arquivos()]
            return self.enviar(200, {"tree": itens, "truncated": False})
        if m := re.search(r"/git/blobs/([0-9a-f]{40})$", self.path):
            with TRAVA:
                for _, c in self.arquivos():
                    if sha(c) == m[1]:
                        return self.enviar(200, c, "text/plain")
        self.enviar(404, {"message": "não encontrado"})

    def do_PUT(self):
        if not self.permitido():
            return
        m = re.fullmatch(r"/api/repos/[\w.-]+/[\w.-]+/contents/(.+)", self.path)
        tamanho = int(self.headers.get("Content-Length") or 0)
        if not m or not CAMINHO.fullmatch(m[1]) or not 0 < tamanho < 20_000_000:
            self.close_connection = True
            return self.enviar(404, {"message": "caminho recusado"})
        try:
            corpo = json.loads(self.rfile.read(tamanho))
            novo = base64.b64decode(corpo["content"], validate=True)
        except (ValueError, KeyError, TypeError):
            return self.enviar(400, {"message": "pedido inválido"})
        destino = self.server.dados / m[1]
        with TRAVA:
            atual = sha(destino.read_bytes()) if destino.exists() else None
            if atual != corpo.get("sha"):
                return self.enviar(409 if corpo.get("sha") else 422, {"message": "o arquivo mudou"})
            destino.parent.mkdir(parents=True, exist_ok=True)
            temporario = destino.with_suffix(".tmp")
            temporario.write_bytes(novo)
            temporario.replace(destino)
        self.enviar(200 if atual else 201, {"content": {"sha": sha(novo)}})

    def log_message(self, *a):
        pass


def servidor(dados, porta=8700, usuario="local", token=None):
    s = ThreadingHTTPServer(("127.0.0.1", porta), Pedido)
    s.dados, s.usuario, s.token = Path(dados), usuario, token
    return s


if __name__ == "__main__":
    a = argparse.ArgumentParser(description="Abre o sistema neste computador.")
    a.add_argument("--porta", type=int, default=8700)
    a.add_argument("--usuario", default=re.sub(r"[^A-Za-z0-9-]", "-", getpass.getuser()))
    a.add_argument("--dados", default=RAIZ / "dados")
    a = a.parse_args()
    s = servidor(a.dados, a.porta, a.usuario)
    print(f"Abra http://localhost:{a.porta} (Ctrl+C encerra)")
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass
