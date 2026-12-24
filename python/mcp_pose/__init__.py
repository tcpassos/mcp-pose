"""mcp-pose for a Python MCP server: the page, the config it reads, and what it sends back.

    from mcp_pose import RESOURCE_MIME, page, shapes, pose_config, tool_result, read_pose, read_guides

Serve `page()` as a `ui://` resource with `RESOURCE_MIME`, and `shapes()` as another one, of
plain text. Answer the tool that opens the page with `tool_result(pose_config(...))`, and in the
save tool check what came with `read_pose` and `read_guides`.
"""
from mcp_pose.config import CONFIG_KEY, GUIDES, pose_config, tool_result
from mcp_pose.page import RESOURCE_MIME, page, shapes
from mcp_pose.saved import PoseError, read_guides, read_pose

__version__ = "0.1.0"

__all__ = [
    "CONFIG_KEY", "GUIDES", "PoseError", "RESOURCE_MIME", "page", "pose_config", "read_guides", "read_pose",
    "shapes", "tool_result",
]
