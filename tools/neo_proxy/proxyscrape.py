"""NEO-PROXY-G001. Run with Python 3.13+ to print a quarantined inventory.
No proxy connections or changes to system routing. Treat all entries as untrusted.
"""
import hashlib
import ipaddress
import json
import re
import urllib.request
from datetime import datetime, timezone

SOURCE = "https://raw.githubusercontent.com/ProxyScrape/free-proxy-list/main/proxies/all/data.txt"
LIMIT = 2_000_000


def inventory(raw):
    if len(raw) > LIMIT:
        raise ValueError("Feed too large")
    entries = set()
    rejected = duplicates = 0
    for line in raw.decode("ascii").splitlines():
        if not line:
            continue
        match = re.fullmatch(r"(https?|socks[45])://([0-9.]{7,15}):([1-9][0-9]{0,4})", line)
        if not match:
            rejected += 1
            continue
        try:
            ip = ipaddress.IPv4Address(match[2])
        except ValueError:
            rejected += 1
            continue
        if not ip.is_global or ip.is_multicast or int(match[3]) > 65535:
            rejected += 1
            continue
        if line in entries:
            duplicates += 1
        entries.add(line)
    if not entries:
        raise ValueError("No valid candidates")
    return dict(source=SOURCE, sha256=hashlib.sha256(raw).hexdigest(),
                processed_at=datetime.now(timezone.utc).isoformat(),
                routing_enabled=False, status="quarantined", rejected=rejected,
                duplicates=duplicates, candidates=sorted(entries))


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


if __name__ == "__main__":
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(SOURCE, timeout=15) as response:
        if response.status != 200:
            raise ValueError("Unexpected response status")
        print(json.dumps(inventory(response.read(LIMIT + 1))))
