import json
from pathlib import Path

import jsonschema
import pytest

from mcp_pose import CONFIG_KEY, PoseError, pose_config, tool_result

SCHEMA = json.loads((Path(__file__).parents[2] / "schema/config.schema.json").read_text(encoding="utf-8"))
POSE = {"version": 1, "size": [832, 1216], "camera": {"az": 0, "el": 5, "dist": 4, "target": [0, 0.9, 0]},
        "figures": [{"at": [0, 0, 0], "turn": 0, "q": {"head": [0, 0, 0, 1]}, "body": {"age": 40}}]}
PERSON = {"shoulder_l": [0.2, 0.4, -3], "shoulder_r": [-0.2, 0.4, -3], "hip_l": [0.1, 0, -3], "hip_r": [-0.1, 0, -3.00001]}


def config(**given):
    made = pose_config(save_tool="save_pose", **given)
    jsonschema.validate(made, SCHEMA)
    return made


def test_the_least():
    assert config() == {"version": 1, "saveTool": {"name": "save_pose", "arguments": {}}}


def test_everything_follows_the_schema():
    made = config(
        save_arguments={"id": 1}, save_url="https://example.com/p/1", sizes=[(832, 1216)], guides=["line", "line", "mesh"],
        pose=POSE, points={"people": [PERSON], "focal": 1500}, pose_resource="pose://1", shapes_resource="ui://shapes",
        image=b"abc", image_mime="image/png", image_tool="picture", image_arguments={"id": 1}, message="", locale="pt-BR",
        body_note="Say the age too.")
    assert made["guides"] == ["line", "mesh"]
    assert made["message"] == ""
    assert made["points"]["people"][0]["hip_r"] == [-0.1, 0.0, -3.0]
    assert set(made) == set(SCHEMA["properties"])


@pytest.mark.parametrize("wrong", [
    {"save_url": "ftp://x"}, {"sizes": []}, {"sizes": [(10, 10)]}, {"sizes": [(512.5, 512)]}, {"guides": []},
    {"guides": ["depth"]}, {"image": b"a", "image_mime": "image/gif"}, {"points": {"people": []}},
    {"points": {"people": [{**PERSON, "hip_l": None}]}}, {"points": {"people": [{**PERSON, "nose": [0, 0, 3]}]}},
    {"points": {"people": [{**PERSON, "hand_l": [[0, 0, -1]]}]}}, {"points": {"people": [PERSON], "focal": 0}},
])
def test_mistakes_show_here(wrong):
    with pytest.raises(ValueError):
        config(**wrong)


def test_a_pose_that_is_not_one():
    with pytest.raises(PoseError):
        config(pose={"version": 1})


def test_the_text_leaves_out_what_the_page_can_ask_for():
    made = config(image=b"abc", pose=POSE, pose_resource="pose://1")
    text, meta = tool_result(made, pose_id="p1")
    assert meta == {CONFIG_KEY: made}
    told = json.loads(text)
    assert told["pose_id"] == "p1"
    assert not {"image", "pose"} & set(told[CONFIG_KEY])
    text, _ = tool_result(config(pose=POSE))
    assert json.loads(text)[CONFIG_KEY]["pose"] == POSE
