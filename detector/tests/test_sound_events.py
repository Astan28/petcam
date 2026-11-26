"""Seam (a): the sound events tracker. Scores and loudness per window in, events out.

Windows are 0.975 s long. Times are each window's start, in seconds.
"""

from petcam_detector.sound_events import EventSettings, SoundEvents

SETTINGS = {
    "barking": EventSettings(start_score=0.30, keep_score=0.15, quiet_seconds=3.0),
    "crash": EventSettings(start_score=0.20, keep_score=0.15, quiet_seconds=1.0, jump_db=10.0),
}

QUIET_DB = -50.0


def feed(events: SoundEvents, t: float, bark: float = 0.0, crash: float = 0.0, db: float = QUIET_DB):
    return [(c.kind, c.event.type, c.event.start, c.event.end) for c in events.feed(t, bark, crash, db)]


def test_a_strong_barking_window_opens_a_barking_event_at_its_start():
    events = SoundEvents(SETTINGS)

    assert feed(events, 0.0) == []
    assert feed(events, 0.5, bark=0.6) == [("opened", "barking", 0.5, None)]


def test_barks_with_short_pauses_are_one_event_that_ends_after_three_quiet_seconds():
    events = SoundEvents(SETTINGS)
    changes = []
    # bark, still barking (weaker), pause, bark again 2 s later, then quiet
    for t, bark in [(0.0, 0.6), (0.5, 0.2), (1.0, 0.0), (1.5, 0.0), (2.0, 0.0), (2.5, 0.5)]:
        changes += feed(events, t, bark=bark)
    for t in (3.0, 3.5, 4.0, 4.5, 5.0, 5.5):
        changes += feed(events, t)
    assert changes == [("opened", "barking", 0.0, None)]

    # 6.0 is more than 3 s after the last barking window (2.5): the event ends where that window ends
    assert feed(events, 6.0) == [("closed", "barking", 0.0, 3.475)]


def test_a_crash_sound_opens_a_crash_event_only_when_it_is_10_db_louder_than_the_background():
    events = SoundEvents(SETTINGS)
    for i in range(10):  # 5 s of a steady -50 dB room
        feed(events, i * 0.5)

    assert feed(events, 5.0, crash=0.5, db=-45.0) == []  # only +5 dB
    assert feed(events, 5.5, crash=0.5, db=-38.0) == [("opened", "crash", 5.5, None)]  # +12 dB


def test_finishing_ends_every_open_event_where_its_last_active_window_ends():
    events = SoundEvents(SETTINGS)
    feed(events, 0.0, bark=0.6)
    feed(events, 0.5, bark=0.8)

    closed = events.finish()

    assert [(c.kind, c.event.type, c.event.start, c.event.end, c.event.peak) for c in closed] == [
        ("closed", "barking", 0.0, 1.475, 0.8)
    ]
    assert events.finish() == []
