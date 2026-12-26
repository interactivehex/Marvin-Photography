"""Marvin Photos dashboard. Runs only on this PC: http://localhost:8770"""
import json
import mimetypes
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
import images  # noqa: E402
import page as site  # noqa: E402

PORT = 8770
STATS_URL = "https://ztxqvkfoprregibylqzn.supabase.co/rest/v1/rpc/stats"
PUBLIC_KEY = "sb_publishable_TonAG62jncBTkPM-Z7usXw_jMssLZk5"
MAX_UPLOAD = 80 * 1024 * 1024
IDLE_EXIT = 10 * 60  # stop by itself this long after the page was closed

lock = threading.Lock()
last_seen = time.time()


class Problem(Exception):
    """Something to tell the user in plain words."""


# ---------- Git ----------
def git(*args, check=True):
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       timeout=180, stdin=subprocess.DEVNULL,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if check and r.returncode:
        raise Problem(f"Git said: {(r.stderr or r.stdout).strip()[-400:]}")
    return r


PATHS = ["index.html", "images"]


def pending():
    changed = bool(git("status", "--porcelain", "--", *PATHS).stdout.strip())
    ahead = git("rev-list", "--count", "@{u}..HEAD", check=False).stdout.strip()
    return changed or ahead not in ("", "0")


def publish():
    if git("branch", "--show-current").stdout.strip() != "main":
        raise Problem("This folder isn't on the main branch, so publishing is switched off.")
    git("add", "-A", "--", *PATHS)
    if git("diff", "--cached", "--quiet", "--", *PATHS, check=False).returncode:
        git("commit", "-m", "Update photos from the dashboard", "--", *PATHS)
    if git("pull", "--rebase", "--autostash", "origin", "main", check=False).returncode:
        git("rebase", "--abort", check=False)
        raise Problem("Couldn't combine your changes with what's on GitHub. Check your internet, then try again. Nothing is lost.")
    if git("push", "origin", "main", check=False).returncode:
        raise Problem("Couldn't reach GitHub. Your changes are saved on this PC, so press Publish again later.")


def discard():
    new = git("ls-files", "--others", "--exclude-standard", "-z", "--", "images").stdout.split("\0")
    for name in filter(None, new):
        target = ROOT / name
        aside = site.REMOVED / target.name
        site.REMOVED.mkdir(exist_ok=True)
        target.replace(aside)
    git("checkout", "HEAD", "--", *PATHS)


# ---------- Photos ----------
def state():
    return {**site.load(), "pending": pending()}


def upload(data, kind, replace):
    if kind not in site.PREFIX:
        raise Problem("Unknown kind of photo.")
    current = site.load()
    items = [current["about"]] if kind == "about" else current["slides" if kind == "slide" else "gallery"]
    old = next((p for p in items if p["stem"] == replace), None)
    if replace and not old:
        raise Problem("That photo isn't on the site any more. Refresh the page.")
    try:
        new = images.process(data, site.new_stem(kind), kind)
    except Exception as e:
        raise Problem("That file couldn't be opened as a photo. Use JPG, PNG or WebP. (iPhone HEIC photos need exporting as JPG first.)") from e
    if old:
        stem = old["stem"]
        old.update(new)
        site.save(current)
        site.set_aside(stem)
    else:
        items.append({**new, "alt": "", "title": "New shoot", "subtitle": time.strftime("%B %Y")})
        site.save(current)


def edit(kind, wanted):
    """Save a new order, new texts, and drop whatever is no longer in the list."""
    key, fields = ("slides", ("title", "subtitle")) if kind == "slide" else ("gallery", ("alt",))
    current = site.load()
    known = {p["stem"]: p for p in current[key]}
    stems = [w["stem"] for w in wanted]
    if len(set(stems)) != len(stems) or not set(stems) <= set(known):
        raise Problem("The page is out of date. Refresh it and try again.")
    current[key] = [{**known[w["stem"]], **{f: str(w.get(f, ""))[:200] for f in fields}} for w in wanted]
    site.save(current)
    for stem in set(known) - set(stems):
        site.set_aside(stem)


def set_year(year):
    year = " ".join(str(year).split())[:20]
    if not year:
        raise Problem("Type a year, for example 2027.")
    current = site.load()
    current["year"] = year
    site.save(current)


# ---------- Visits ----------
def stats(days, tz):
    key = (HERE / "key.txt")
    if not key.exists():
        raise Problem("The private key file (_dashboard/key.txt) is missing, so visits can't be read.")
    body = json.dumps({"p_key": key.read_text().strip(), "p_days": days, "p_tz": tz}).encode()
    req = urllib.request.Request(STATS_URL, body, {"Content-Type": "application/json", "apikey": PUBLIC_KEY})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise Problem(f"Supabase refused the request ({e.code}). The key in _dashboard/key.txt may be wrong.") from e
    except OSError as e:
        raise Problem("Couldn't reach the visit counter. Check your internet. If this keeps happening, Supabase may have paused "
                      "the project: open supabase.com, pick Marvin Photos and press Resume.") from e


# ---------- Web server ----------
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body, kind="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def handle_safely(self, action):
        global last_seen
        last_seen = time.time()
        # Only this PC's own dashboard page may talk to this server
        if self.headers.get("Host") not in (f"localhost:{PORT}", f"127.0.0.1:{PORT}"):
            return self.reply(403, {"error": "Not allowed."})
        try:
            action()
        except (Problem, site.SiteError) as e:
            self.reply(400, {"error": str(e)})
        except ConnectionError:
            pass
        except Exception as e:
            self.reply(500, {"error": f"Something went wrong: {type(e).__name__}: {e}"})

    def do_GET(self):
        self.handle_safely(self.get)

    def do_POST(self):
        self.handle_safely(self.post)

    def get(self):
        url = urlsplit(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        if url.path == "/":
            return self.reply(200, (HERE / "ui.html").read_bytes(), "text/html; charset=utf-8")
        if url.path == "/api/ping":
            return self.reply(200, {"app": "marvin-photos"})
        if url.path == "/api/state":
            with lock:
                return self.reply(200, state())
        if url.path == "/api/stats":
            return self.reply(200, stats(int(q.get("days", 30)), q.get("tz", "UTC")))
        if url.path.startswith("/site/"):
            target = (ROOT / (unquote(url.path[6:]) or "index.html")).resolve()
            inside = target.is_relative_to(ROOT) and not any(p.startswith((".", "_")) for p in target.relative_to(ROOT).parts)
            if inside and target.is_file():
                kind = "image/webp" if target.suffix == ".webp" else mimetypes.guess_type(target.name)[0]
                return self.reply(200, target.read_bytes(), kind or "application/octet-stream")
        self.reply(404, {"error": "Not found."})

    def post(self):
        # A website can't send this header to us, so other sites can't press our buttons
        if self.headers.get("X-Dashboard") != "1":
            return self.reply(403, {"error": "Not allowed."})
        size = int(self.headers.get("Content-Length", 0))
        if size > MAX_UPLOAD:
            self.close_connection = True
            return self.reply(400, {"error": "That photo is over 80 MB. Export a smaller one."})
        body = self.rfile.read(size)
        url = urlsplit(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        with lock:
            if url.path == "/api/upload":
                upload(body, q.get("kind"), q.get("replace"))
            elif url.path == "/api/edit":
                edit(q.get("kind"), json.loads(body)["items"])
            elif url.path == "/api/year":
                set_year(json.loads(body)["year"])
            elif url.path == "/api/publish":
                publish()
            elif url.path == "/api/discard":
                discard()
            else:
                return self.reply(404, {"error": "Not found."})
            self.reply(200, state())


def already_running():
    try:
        with urllib.request.urlopen(f"http://localhost:{PORT}/api/ping", timeout=2) as r:
            return json.load(r).get("app") == "marvin-photos"
    except (OSError, ValueError):
        return False


def main():
    address = f"http://localhost:{PORT}/"
    show = "--no-browser" not in sys.argv
    if already_running():
        if show:
            webbrowser.open(address)
        return
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    server.daemon_threads = True

    def watch():
        while time.time() - last_seen < IDLE_EXIT:
            time.sleep(15)
        with lock:  # let any publish finish first
            server.shutdown()

    threading.Thread(target=watch, daemon=True).start()
    if show:
        webbrowser.open(address)
    server.serve_forever()


if __name__ == "__main__":
    main()
