from collections import deque
from threading import Lock
from time import monotonic
from typing import Dict, Optional


class ContactSubmissionRateLimiter:
    def __init__(self, max_requests: int = 5, window_seconds: int = 900, max_clients: int = 10000):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_clients = max_clients
        self._attempts: Dict[str, deque] = {}
        self._last_cleanup = 0.0
        self._lock = Lock()

    def is_limited(self, client_key: str, now: Optional[float] = None) -> bool:
        if not client_key:
            return True

        current_time = monotonic() if now is None else now
        with self._lock:
            if current_time - self._last_cleanup >= min(self.window_seconds, 60):
                expired_keys = []
                for key, attempts in self._attempts.items():
                    while attempts and current_time - attempts[0] >= self.window_seconds:
                        attempts.popleft()
                    if not attempts:
                        expired_keys.append(key)
                for key in expired_keys:
                    del self._attempts[key]
                self._last_cleanup = current_time

            attempts = self._attempts.get(client_key)
            if attempts is None:
                if len(self._attempts) >= self.max_clients:
                    return True
                attempts = deque()
                self._attempts[client_key] = attempts

            while attempts and current_time - attempts[0] >= self.window_seconds:
                attempts.popleft()
            if len(attempts) >= self.max_requests:
                return True

            attempts.append(current_time)
            return False


contact_submission_rate_limiter = ContactSubmissionRateLimiter()
