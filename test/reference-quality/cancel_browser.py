"""Cancellation contract: close context, driver and fake service before exit."""
import json
import signal
import threading
import time
from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright

state = Path('.ai-agent-kit/cancellation.json')
def cancel(*_):
    raise KeyboardInterrupt()
signal.signal(signal.SIGTERM, cancel)
server = HTTPServer(('127.0.0.1', 0), BaseHTTPRequestHandler)
thread = threading.Thread(target=server.serve_forever)
thread.start()
closed = False
driver = None
manager = sync_playwright()
try:
    with manager as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context()
        page = context.new_page()
        page.set_content('<main>Cancellation fixture</main>')
        # Instrumentation only: record the actual driver process for cleanup proof.
        driver = manager._client._transport._proc.pid
        state.write_text(json.dumps({'ready': True, 'driver_pid': driver}))
        try:
            while True:
                time.sleep(0.1)
        finally:
            context.close()
            browser.close()
            closed = True
except KeyboardInterrupt:
    pass
finally:
    server.shutdown()
    server.server_close()
    thread.join(timeout=2)
    state.write_text(json.dumps({'closed': closed, 'service_stopped': not thread.is_alive(), 'driver_pid': driver}))
raise SystemExit(130)
