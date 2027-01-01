"""Tests use their own empty storage folder, never the real one."""
import os
import tempfile

os.environ["LEAKGUARD_STORAGE"] = tempfile.mkdtemp(prefix="leakguard-test-")
