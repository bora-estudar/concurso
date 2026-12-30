"""O servidor local só atende este computador e só toca em arquivos de dados."""
import base64, http.client, json, mimetypes, sys, tempfile, threading, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "ferramentas"))
import local

URL = "/api/repos/x/y/contents/"


class Local(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        self.addCleanup(self.pasta.cleanup)
        self.s = local.servidor(self.pasta.name, porta=0, usuario="ana")
        threading.Thread(target=self.s.serve_forever, daemon=True).start()
        self.addCleanup(self.s.server_close)
        self.addCleanup(self.s.shutdown)

    def pedir(self, metodo, caminho, corpo=None, **cab):
        c = http.client.HTTPConnection("127.0.0.1", self.s.server_port, timeout=5)
        cab = {k.replace("_", "-"): v for k, v in cab.items()}
        c.request(metodo, caminho, json.dumps(corpo) if corpo is not None else None, cab)
        r = c.getresponse()
        dados = r.read()
        c.close()
        return r.status, dados

    def gravar(self, caminho, texto, **extra):
        return self.pedir("PUT", URL + caminho, {"content": base64.b64encode(texto.encode()).decode(), **extra})

    def test_so_localhost(self):
        self.assertEqual(self.s.server_address[0], "127.0.0.1")

    def test_recusa_outros_sites(self):
        self.assertEqual(self.pedir("GET", "/api/user", Host="mau.example")[0], 403)
        self.assertEqual(self.pedir("GET", "/", Host="mau.example:80")[0], 403)
        self.assertEqual(self.pedir("PUT", URL + "questoes/a.json", {}, Origin="https://mau.example")[0], 403)

    def test_nao_sai_da_pasta(self):
        for p in ["../fora.json", "questoes/../../fora.json", "questoes/%2e%2e/x.json", "questoes/a.py", "progresso/../a.json", "a.json"]:
            self.assertEqual(self.gravar(p, "x")[0], 404, p)
        for p in ["/../ferramentas/local.py", "/%2e%2e/ferramentas/local.py", "/../dados/questoes/amostra.json"]:
            self.assertEqual(self.pedir("GET", p)[0], 404, p)

    def test_grava_le_e_detecta_conflito(self):
        st, r = self.gravar("questoes/a.json", "[1]")
        sha = json.loads(r)["content"]["sha"]
        self.assertEqual(st, 201)
        self.assertEqual(self.gravar("questoes/a.json", "[2]")[0], 422)
        self.assertEqual(self.gravar("questoes/a.json", "[2]", sha="0" * 40)[0], 409)
        self.assertEqual(self.gravar("questoes/a.json", "[2]", sha=sha)[0], 200)
        arvore = json.loads(self.pedir("GET", "/api/repos/x/y/git/trees/main?recursive=1")[1])["tree"]
        self.assertEqual(self.pedir("GET", "/api/repos/x/y/git/blobs/" + arvore[0]["sha"]), (200, b"[2]"))

    def test_figuras_so_leitura(self):
        pasta = Path(self.pasta.name) / "figuras"
        pasta.mkdir()
        conteudo = b"RIFF\0\xff\r\n"
        for nome in ["grafico-1.webp", "Fora do padrao.webp", "x.svg", "x.png"]:
            (pasta / nome).write_bytes(conteudo)
        arvore = json.loads(self.pedir("GET", "/api/repos/x/y/git/trees/main?recursive=1")[1])["tree"]
        self.assertEqual([(a["path"], a["size"]) for a in arvore], [("figuras/grafico-1.webp", len(conteudo))])
        self.assertEqual(self.pedir("GET", "/api/repos/x/y/git/blobs/" + arvore[0]["sha"]), (200, conteudo))
        self.assertEqual(self.gravar("figuras/nova.webp", "x")[0], 404)

    def test_tipos_nao_dependem_do_sistema(self):
        mimetypes.add_type("text/plain", ".js")  # como em alguns registros do Windows
        self.addCleanup(mimetypes.init)
        for caminho, tipo in {"/": "text/html", "/app.js": "text/javascript", "/estilo.css": "text/css", "/edital.json": "application/json",
                              "/icone.svg": "image/svg+xml", "/manifest.webmanifest": "application/manifest+json", "/modelo.csv": "text/csv",
                              "/katex/fonts/KaTeX_Main-Regular.woff2": "font/woff2"}.items():
            c = http.client.HTTPConnection("127.0.0.1", self.s.server_port, timeout=5)
            c.request("GET", caminho)
            r = c.getresponse()
            r.read()
            self.assertEqual(r.headers["Content-Type"], tipo, caminho)
            c.close()

    def test_chave(self):
        self.s.token = "certa"
        self.assertEqual(self.pedir("GET", "/api/user")[0], 401)
        self.assertEqual(self.pedir("GET", "/api/user", Authorization="Bearer certa")[0], 200)


if __name__ == "__main__":
    unittest.main()
