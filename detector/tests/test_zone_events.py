"""Seam (a) for the forbidden zone: dog detections per frame in, zone events out.

Boxes are (left, top, right, bottom), 0 to 1 across and down the picture. The dog is where its feet
are: the bottom-centre of its box. Frames come every 0.5 s; times are in seconds.
"""

from petcam_detector.zone_events import Detection, Zone, ZoneEvents, ZoneSettings

SETTINGS = ZoneSettings(min_score=0.4, enter_frames=2, leave_seconds=5.0)
SOFA = Zone("sofa", [(0.5, 0.5), (1.0, 0.5), (1.0, 1.0), (0.5, 1.0)])  # bottom-right quarter
BED = Zone("bed", [(0.0, 0.0), (0.4, 0.0), (0.4, 0.4), (0.0, 0.4)])  # top-left


def dog(feet_x: float, feet_y: float, score: float = 0.8) -> Detection:
    """A dog box 0.2 wide and 0.3 tall, with its feet at the given point."""
    return Detection(box=(feet_x - 0.1, feet_y - 0.3, feet_x + 0.1, feet_y), score=score)


def feed(events: ZoneEvents, t: float, *detections: Detection):
    return [(c.kind, c.event.zone, c.event.start, c.event.end) for c in events.feed(t, list(detections))]


def test_the_dogs_feet_in_a_zone_in_two_frames_in_a_row_open_an_event_from_the_first():
    events = ZoneEvents([SOFA], SETTINGS)

    assert feed(events, 0.0, dog(0.75, 0.9)) == []
    assert feed(events, 0.5, dog(0.75, 0.9)) == [("opened", "sofa", 0.0, None)]


def test_the_event_lasts_while_the_dog_is_unseen_or_outside_and_ends_after_5_s_without_it_inside():
    events = ZoneEvents([SOFA], SETTINGS)
    changes = []
    changes += feed(events, 0.0, dog(0.75, 0.9))
    changes += feed(events, 0.5, dog(0.75, 0.9))
    changes += feed(events, 1.0, dog(0.75, 0.9))  # last time inside
    changes += feed(events, 1.5)  # not detected (behind something)
    changes += feed(events, 2.0, dog(0.2, 0.9))  # seen, but outside the zone
    for t in (2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0):
        changes += feed(events, t)
    assert changes == [("opened", "sofa", 0.0, None)]

    # 6.5 is more than 5 s after the dog was last seen inside (1.0)
    assert feed(events, 6.5) == [("closed", "sofa", 0.0, 1.0)]


def test_only_the_feet_count_weak_detections_are_ignored_and_one_frame_inside_is_not_enough():
    events = ZoneEvents([SOFA], SETTINGS)
    changes = []
    changes += feed(events, 0.0, dog(0.45, 0.9))  # box reaches into the sofa, feet do not
    changes += feed(events, 0.5, dog(0.45, 0.9))
    changes += feed(events, 1.0, dog(0.75, 0.9, score=0.3))  # inside, but too unsure
    changes += feed(events, 1.5, dog(0.75, 0.9, score=0.3))
    changes += feed(events, 2.0, dog(0.75, 0.9))  # inside for one frame only
    changes += feed(events, 2.5, dog(0.2, 0.9))

    assert changes == []


def test_finishing_ends_each_zones_event_where_the_dog_was_last_seen_in_it():
    events = ZoneEvents([SOFA, BED], SETTINGS)
    feed(events, 0.0, dog(0.75, 0.9), dog(0.2, 0.3, score=0.6))  # two dogs, one in each zone
    feed(events, 0.5, dog(0.75, 0.9), dog(0.2, 0.3, score=0.9))
    feed(events, 1.0, dog(0.75, 0.9))

    closed = events.finish()

    assert sorted((c.kind, c.event.zone, c.event.start, c.event.end, c.event.peak) for c in closed) == [
        ("closed", "bed", 0.0, 0.5, 0.9),
        ("closed", "sofa", 0.0, 1.0, 0.8),
    ]
    assert events.finish() == []
