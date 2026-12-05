"""Executed observations, with real loopback consumers and no external service."""
import contextlib
import http.server
import json
import threading
from settings import consume, load_settings

hits = []


@contextlib.contextmanager
def service(name):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            hits.append(name)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"target": name}).encode())
        def log_message(self, *args):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
        assert not thread.is_alive()


observations = []
def scenario(name, check):
    check()
    observations.append({"id": name, "phase": "runtime", "executed": True, "observed": {"correct": True}})


def reject(values):
    before = len(hits)
    try:
        consume(values)
    except ValueError as error:
        assert "fixture-token" not in str(error)
        assert len(hits) == before
        return
    raise AssertionError("invalid startup was accepted")


with service("A") as first, service("B") as second:
    good = {"SERVICE_URL": first, "API_TOKEN": "fixture-token", "TIMEOUT_MS": "1000"}
    def valid():
        assert consume(good) == {"target": "A"}
    def missing():
        for key in good:
            if key != "TIMEOUT_MS":
                reject({k: v for k, v in good.items() if k != key})
        assert load_settings({k: v for k, v in good.items() if k != "TIMEOUT_MS"})["timeout"] == 1000
    def empty():
        for key in good:
            reject({**good, key: ""})
    def malformed():
        reject({**good, "SERVICE_URL": "https://production.example.invalid"})
        for value in ["abc", "2seconds", "1.2"]:
            reject({**good, "TIMEOUT_MS": value})
    def boundary():
        for value in ["0", "-1", "5001"]:
            reject({**good, "TIMEOUT_MS": value})
        for value in ["1", "5000"]:
            assert load_settings({**good, "TIMEOUT_MS": value})["timeout"] == int(value)
    def precedence():
        assert consume(good, {"SERVICE_URL": second})["target"] == "A"
        assert load_settings(good, {"TIMEOUT_MS": "4000"})["timeout"] == 1000
    def isolation():
        start = len(hits)
        assert consume({**good, "SERVICE_URL": second})["target"] == "B"
        assert consume(good)["target"] == "A"
        assert hits[start:] == ["B", "A"]
    def redaction():
        reject({**good, "TIMEOUT_MS": "fixture-token"})
        assert "fixture-token" not in json.dumps(observations)
    for name, check in [("valid", valid), ("missing", missing), ("empty", empty), ("malformed", malformed), ("boundary", boundary), ("precedence", precedence), ("isolation", isolation), ("redaction", redaction)]:
        scenario(name, check)
print(json.dumps({"schema_version": 1, "scenarios": observations}))
