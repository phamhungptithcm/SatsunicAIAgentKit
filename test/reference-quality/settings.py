"""Small consumer fixture: one existing loader, explicit sources and bounds."""
import json
import urllib.request
from urllib.parse import urlparse


def load_settings(environment, file_values=None):
    values = {"TIMEOUT_MS": "1000", **(file_values or {}), **environment}
    endpoint = values.get("SERVICE_URL")
    if not endpoint:
        raise ValueError("SERVICE_URL is required")
    parsed = urlparse(endpoint)
    if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or not parsed.port:
        raise ValueError("SERVICE_URL must identify the isolated fixture service")
    try:
        timeout = int(values["TIMEOUT_MS"])
    except (ValueError, TypeError):
        raise ValueError("TIMEOUT_MS must be an integer") from None
    if not 1 <= timeout <= 5000:
        raise ValueError("TIMEOUT_MS must be between 1 and 5000")
    if not values.get("API_TOKEN"):
        raise ValueError("API_TOKEN is required")
    return {"url": endpoint, "timeout": timeout, "token": values["API_TOKEN"]}


def consume(environment, file_values=None):
    settings = load_settings(environment, file_values)
    request = urllib.request.Request(settings["url"], headers={"Authorization": settings["token"]})
    with urllib.request.urlopen(request, timeout=settings["timeout"] / 1000) as response:
        return json.load(response)
