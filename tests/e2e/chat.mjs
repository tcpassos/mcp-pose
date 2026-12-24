// A stand-in for a chat program: it frames the built page and answers the MCP Apps messages the page
// sends, recording them for the test to read. The frame has no origin of its own and the policy that
// MCP Apps asks for when a server names no hosts.
const POLICY = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "media-src 'self' data:",
  "connect-src 'none'",
].join('; ');

/**
 * `options`: `result` (what the tool that opens the page answered), `context` and `capabilities` (what the
 * chat says of itself), `resources` (text by URI), `tools` (answer by tool name), `connect` (hosts the page may reach),
 * `storage` (the frame keeps what the page stores), `cancelled` (the tool is stopped before it answers),
 * `silent` (methods that are never answered).
 */
export function chatHtml(page, options) {
  const policy = options.connect ? POLICY.replace("connect-src 'none'", `connect-src ${options.connect}`) : POLICY;
  const framed = page.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
  const inScript = value => JSON.stringify(value).replaceAll('</', '<\\/').replaceAll('<!--', '<\\!--');
  const script = `
    const options = ${inScript(options)}, frame = document.getElementById("app");
    window.calls = []; window.said = []; window.mode = "inline";
    const send = message => frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*");
    window.changeContext = params => send({ method: "ui/notifications/host-context-changed", params });
    addEventListener("message", ({ data: msg }) => {
      if (!msg || !msg.method || (options.silent || []).includes(msg.method)) return;
      const answer = result => send({ id: msg.id, result }), refuse = message => send({ id: msg.id, error: { code: -32603, message } });
      switch (msg.method) {
        case "ui/initialize":
          return answer({ protocolVersion: "2026-01-26", hostInfo: { name: "stand-in", version: "0" }, hostCapabilities: options.capabilities, hostContext: { displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"], ...options.context } });
        case "ui/notifications/initialized":
          if (options.cancelled) return send({ method: "ui/notifications/tool-cancelled", params: {} });
          return send({ method: "ui/notifications/tool-result", params: options.result });
        case "ui/notifications/size-changed":
          if (window.mode === "inline") frame.style.height = msg.params.height + "px";
          return;
        case "ui/request-display-mode":
          window.mode = frame.className = msg.params.mode;
          answer({ mode: window.mode });
          return window.changeContext({ displayMode: window.mode });
        case "ui/message":
          window.said.push(msg.params);
          return options.refuseMessage ? answer({ isError: true }) : answer({});
        case "resources/read": {
          const text = (options.resources || {})[msg.params.uri];
          return text === undefined ? refuse("no such resource") : answer({ contents: [{ uri: msg.params.uri, text }] });
        }
        case "tools/call": {
          window.calls.push(msg.params);
          const result = (options.tools || {})[msg.params.name];
          return result ? answer(result) : refuse("this chat does not call tools for a page");
        }
      }
    });
    frame.srcdoc = ${inScript(framed)};
  `;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:${options.context?.theme === 'light' ? '#fff' : '#212121'}">
    <style>#app { width: 100%; height: 150px; border: 0; display: block } #app.fullscreen { position: fixed; inset: 0; height: 100% !important }</style>
    <iframe id="app" sandbox="allow-scripts${options.storage ? ' allow-same-origin' : ''}"></iframe><script>${script}</script></body></html>`;
}
