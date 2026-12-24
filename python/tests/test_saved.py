import base64
import copy
import json

import pytest

from mcp_pose import RESOURCE_MIME, PoseError, page, read_guides, read_pose, shapes

POSE = {"version": 1, "size": [832, 1216], "camera": {"az": 0, "el": 5, "dist": 4, "target": [0, 0.9, 0]},
        "figures": [{"at": [0, 0, 0], "turn": 0, "q": {"head": [0, 0, 0, 1]}}]}
PNG = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" + (832).to_bytes(4, "big") + (1216).to_bytes(4, "big") + b"\x08\x02\0\0\0" + b"\0" * 8


def guide(data=PNG):
    return {"mimeType": "image/png", "data": base64.b64encode(data).decode()}


def test_a_pose_comes_back_as_it_was_without_strange_keys():
    assert read_pose({**POSE, "more": 1}) == POSE
    assert read_pose(json.dumps(POSE)) == POSE


def change(path, value):
    pose = copy.deepcopy(POSE)
    at = pose
    for key in path[:-1]:
        at = at[key]
    at[path[-1]] = value
    return pose


@pytest.mark.parametrize("wrong", [
    None, [], "{", {}, change(["version"], 2), change(["size"], [832]), change(["size"], [832, 99999]),
    change(["size"], [True, 832]), change(["camera"], None), change(["camera", "dist"], 0),
    change(["camera", "az"], float("nan")), change(["figures"], []), change(["figures"], POSE["figures"] * 3),
    change(["figures", 0, "q"], {"head": [0, 0, 0, 0]}), change(["figures", 0, "q"], {"head": "x"}),
    change(["figures", 0, "body"], {"age": "old"}),
])
def test_anything_else_is_refused(wrong):
    with pytest.raises(PoseError):
        read_pose(wrong)


def test_guides():
    assert read_guides({"line": guide()}, (832, 1216)) == {"line": PNG}
    assert read_guides({"line": guide()}) == {"line": PNG}


@pytest.mark.parametrize("wrong", [
    None, {}, {"../x": guide()}, {"line": "text"}, {"line": {"data": "%%"}}, {"line": guide(b"GIF89a" + b"\0" * 40)},
    {"line": guide(PNG[:20])},
])
def test_guides_that_are_not(wrong):
    with pytest.raises(PoseError):
        read_guides(wrong)


def test_a_guide_of_another_size():
    with pytest.raises(PoseError):
        read_guides({"line": guide()}, [1024, 1024])


def test_the_page_is_here():
    assert page().lower().startswith("<!doctype html>")
    assert "http-equiv" not in page()
    assert base64.b64decode(shapes(), validate=True).startswith(b"\x1f\x8b")
    assert RESOURCE_MIME == "text/html;profile=mcp-app"


def test_what_is_out_of_all_measure_is_refused_too():
    pose = json.loads(json.dumps(POSE))
    pose["figures"][0]["turn"] = 10 ** 400
    with pytest.raises(PoseError):
        read_pose(pose)
    pose = json.loads(json.dumps(POSE))
    pose["figures"][0]["q"] = {f"bone{i}": [0, 0, 0, 1] for i in range(101)}
    with pytest.raises(PoseError):
        read_pose(pose)
    with pytest.raises(PoseError):
        read_pose("[" * 200_000)
