import unittest

from backend.contact_protection import ContactSubmissionRateLimiter


class ContactSubmissionRateLimiterTests(unittest.TestCase):
    def test_limits_a_client_until_the_window_expires(self):
        limiter = ContactSubmissionRateLimiter(max_requests=2, window_seconds=10)

        self.assertFalse(limiter.is_limited("client-a", now=100))
        self.assertFalse(limiter.is_limited("client-a", now=101))
        self.assertTrue(limiter.is_limited("client-a", now=102))
        self.assertFalse(limiter.is_limited("client-a", now=110))

    def test_clients_have_independent_limits_and_empty_keys_are_rejected(self):
        limiter = ContactSubmissionRateLimiter(max_requests=1, window_seconds=10)

        self.assertFalse(limiter.is_limited("client-a", now=100))
        self.assertFalse(limiter.is_limited("client-b", now=100))
        self.assertTrue(limiter.is_limited("", now=100))


if __name__ == "__main__":
    unittest.main()
