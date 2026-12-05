
import time
from focus_tracker import FocusTracker

tracker = FocusTracker(away_threshold=3)

tracker.start_session()

print("\nSimulating focus session...\n")

# Focus for 5 seconds
for i in range(5):
    tracker.update(True)
    time.sleep(1)

# Away for 5 seconds
for i in range(5):
    tracker.update(False)
    time.sleep(1)

# Return to focus
for i in range(5):
    tracker.update(True)
    time.sleep(1)

print("\nSESSION RESULTS")

stats = tracker.get_stats()

for key, value in stats.items():
    print(f"{key}: {value}")
