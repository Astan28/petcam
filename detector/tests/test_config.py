import json

from petcam_detector.config import load_config, load_zones

DEFAULTS = {
    "apiUrl": "http://127.0.0.1:3000",
    "streamUrl": "rtsp://127.0.0.1:8554/dog",
    "barking": {"startScore": 0.5, "keepScore": 0.2, "quietSeconds": 3},
    "crash": {"startScore": 0.2, "keepScore": 0.15, "quietSeconds": 1, "jumpDb": 10},
    "forbiddenZone": {"minScore": 0.4, "enterFrames": 2, "leaveSeconds": 5},
}


def test_her_settings_win_and_anything_missing_comes_from_the_defaults(tmp_path):
    defaults = tmp_path / "defaults.json"
    defaults.write_text(json.dumps(DEFAULTS))
    own = tmp_path / "detector.json"

    assert load_config(own, defaults).events["barking"].start_score == 0.5

    own.write_text(json.dumps({"barking": {"startScore": 0.7}}))
    config = load_config(own, defaults)
    assert (config.events["barking"].start_score, config.events["barking"].keep_score) == (0.7, 0.2)
    assert config.stream_url == "rtsp://127.0.0.1:8554/dog"


def test_her_zones_replace_the_default_zones_as_a_whole(tmp_path):
    defaults = tmp_path / "defaults.json"
    defaults.write_text(json.dumps({"zones": [{"name": "example", "points": [[0, 0], [1, 0], [1, 1]]}]}))
    own = tmp_path / "zones.json"

    assert [zone.name for zone in load_zones(own, defaults)] == ["example"]

    own.write_text(json.dumps({"zones": [{"name": "sofa", "points": [[0, 0.5], [0.5, 0.5], [0.5, 1]]}]}))
    assert [zone.name for zone in load_zones(own, defaults)] == ["sofa"]
