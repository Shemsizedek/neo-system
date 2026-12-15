import unittest
from proxyscrape import inventory, LIMIT


class FeedTests(unittest.TestCase):
    def test_filter(self):
        good = [s + "://8.8.8.8:443" for s in ("http", "https", "socks4", "socks5")]
        bad = ["127.0.0.1:80", "10.0.0.1:80", "169.254.169.254:80", "224.0.0.1:80",
               "user@8.8.8.8:80", "localhost:80", "8.8.8.8:0", "8.8.8.8:65536",
               "8.8.8.8:80/path", "999.1.1.1:80"]
        result = inventory("\n".join(good * 2 + ["http://" + x for x in bad]).encode())
        self.assertEqual(result["candidates"], sorted(good))
        self.assertEqual(result["duplicates"], 4)
        self.assertEqual(result["rejected"], len(bad))
        self.assertFalse(result["routing_enabled"])

    def test_fail_closed(self):
        for raw in (b"", b"<html>", b"x" * (LIMIT + 1), b"\xff"):
            with self.assertRaises(ValueError):
                inventory(raw)
