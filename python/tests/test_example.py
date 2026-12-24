"""The example server, called as a chat program calls it."""
import asyncio
import base64
import json
import sys
from pathlib import Path

import pytest

pytest.importorskip("mcp.server.mcpserver", reason="the example needs mcp 2")
from mcp import Client, StdioServerParameters, stdio_client  # noqa: E402

from test_saved import PNG, POSE  # noqa: E402

SERVER = Path(__file__).parents[2] / "examples/server.py"


def test_a_pose_is_opened_saved_and_read(tmp_path):
    async def talk():
        async with Client(stdio_client(StdioServerParameters(command=sys.executable, args=[str(SERVER), str(tmp_path)]))) as chat:
            opened = await chat.call_tool("edit_pose", {})
            config = opened.meta["mcp-pose"]
            pose_id = json.loads(opened.content[0].text)["pose_id"]
            assert config["saveTool"] == {"name": "save_pose", "arguments": {"pose_id": pose_id}}
            stored = await chat.read_resource(config["poseResource"])
            assert stored.contents[0].text == ""
            assert "<html" in (await chat.read_resource("ui://mcp-pose/editor")).contents[0].text
            assert (await chat.read_resource(config["shapesResource"])).contents[0].text

            picture = {"mimeType": "image/png", "data": base64.b64encode(PNG).decode()}
            wrong = await chat.call_tool("save_pose", {"pose_id": "../x", "pose": POSE, "guides": {"line": picture}})
            assert "error" in json.loads(wrong.content[0].text)
            saved = await chat.call_tool("save_pose", {"pose_id": pose_id, "pose": POSE, "guides": {"line": picture}})
            assert json.loads(saved.content[0].text) == {}
            stored = await chat.read_resource(config["poseResource"])
            assert json.loads(stored.contents[0].text) == POSE
            got = await chat.call_tool("get_pose", {"pose_id": pose_id})
            assert base64.b64decode(got.content[0].data) == PNG

    asyncio.run(talk())
