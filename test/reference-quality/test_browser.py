import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import total
import pytest
from playwright.sync_api import expect


@pytest.mark.parametrize("environment", ["A", "B"])
def test_consumer_target(page, environment):
    # The fixture route is isolated and exercises an actual Chromium page.
    page.route("http://fixture.invalid/**", lambda route: route.fulfill(
        status=200, content_type="text/html", body=f"<main><h1>Environment {environment if total(2, 3) == 5 else chr(88)}</h1></main>"))
    page.goto("http://fixture.invalid/")
    expected = environment
    expect(page.get_by_role("heading")).to_have_text(f"Environment {expected}", timeout=1000)
