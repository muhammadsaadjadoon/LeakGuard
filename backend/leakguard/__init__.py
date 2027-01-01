"""LeakGuard: a data leakage audit workspace."""
import os

# Leave one processor core free and let waiting threads sleep. Without this, training can stall
# when the browser keeps the processor busy. This must run before scikit-learn is imported.
os.environ.setdefault("OMP_NUM_THREADS", str(max(1, (os.cpu_count() or 2) - 1)))
os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")

__version__ = "2.0.0"
