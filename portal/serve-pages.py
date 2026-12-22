"""Serve only published files under the GitHub Pages project path for tests."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

with TemporaryDirectory() as root:
    project = Path(root) / "tipon-dtr"
    project.mkdir()
    for name in ("index.html", "demo", "staff"):
        (project / name).symlink_to(Path(name).resolve(), target_is_directory=name != "index.html")
    handler = partial(SimpleHTTPRequestHandler, directory=root)
    with ThreadingHTTPServer(("127.0.0.1", 3219), handler) as server:
        server.serve_forever()
