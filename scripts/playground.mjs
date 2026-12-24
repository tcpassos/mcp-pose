// Builds dist/playground.html: the page framed by a stand-in chat program, to try the editor in a browser
// with no server and no chat. Nothing leaves the browser.
import { readFileSync, writeFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const inScript = value => JSON.stringify(value).replaceAll('</', '<\\/').replaceAll('<!--', '<\\!--');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>mcp-pose playground</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 14px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 1100px; padding: 16px; background: light-dark(#f3f4f6, #17181b); color: light-dark(#111827, #ecedf0); }
  h1 { font-size: 18px; margin: 0 0 4px; } h2 { font-size: 14px; margin: 0 0 8px; }
  p { margin: 0 0 12px; color: light-dark(#4b5563, #adb0ba); }
  .controls { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 12px; }
  select, button { font: inherit; min-height: 36px; padding: 0 10px; }
  #app { display: block; height: 200px; border: 0; border-radius: 14px; background: light-dark(#fff, #212121); }
  #app.fullscreen { position: fixed; inset: 0; z-index: 9; width: 100% !important; height: 100% !important; border-radius: 0; }
  #out { margin-top: 20px; } #guides { display: flex; flex-wrap: wrap; gap: 12px; }
  figure { margin: 0; } figure img { display: block; height: 260px; border-radius: 8px; box-shadow: 0 0 0 1px #8884; }
  figcaption { font-size: 13px; }
</style>
</head>
<body>
<h1>mcp-pose playground</h1>
<p>The page as a chat program shows it, with this file in the place of the chat program and of the server.</p>
<div class="controls">
  <label>Open with <select id="with"><option value="">a person standing</option><option value="points">a person found in a picture</option><option value="saved">the pose saved last</option></select></label>
  <label>Language <select id="locale"><option value="">of this browser</option><option>en</option><option>pt-BR</option></select></label>
  <label>Theme <select id="theme"><option value="">of this browser</option><option>light</option><option>dark</option></select></label>
  <label>Width <select id="width"><option value="100%">all</option><option value="768px">768</option><option value="390px">390</option></select></label>
  <button id="again">Open again</button>
</div>
<iframe id="app" title="Pose editor" sandbox="allow-scripts"></iframe>
<div id="out" hidden><h2>What the save tool got, and what the page said in the chat</h2><p id="said"></p><div id="guides"></div></div>
<script>
const PAGE = ${inScript(read('dist/index.html'))};
const SHAPES = ${inScript(read('python/mcp_pose/shapes.txt').trim())};
const PERSON = ${read('tests/fixtures/person.json').trim()};
const $ = id => document.getElementById(id), frame = $('app');
let saved = '', mode = 'inline';
const send = message => frame.contentWindow.postMessage({ jsonrpc: '2.0', ...message }, '*');
function open() {
  const config = { version: 1, saveTool: { name: 'save_pose', arguments: {} }, shapesResource: 'ui://playground/shapes' };
  if ($('with').value === 'points') Object.assign(config, { sizes: [PERSON.size], points: PERSON.points });
  if ($('with').value === 'saved') config.poseResource = 'pose://last';
  frame.dataset.config = JSON.stringify(config);
  frame.style.width = $('width').value; frame.srcdoc = PAGE;
}
addEventListener('message', ({ source, data: msg }) => {
  if (source !== frame.contentWindow || !msg?.method) return;
  const answer = result => send({ id: msg.id, result });
  const texts = { 'ui://playground/shapes': SHAPES, 'pose://last': saved };
  switch (msg.method) {
    case 'ui/initialize':
      return answer({
        protocolVersion: '2026-01-26', hostInfo: { name: 'playground', version: '0' },
        hostCapabilities: { message: { text: {} }, serverResources: {}, serverTools: {} },
        hostContext: {
          displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'],
          locale: $('locale').value || navigator.language,
          theme: $('theme').value || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
        },
      });
    case 'ui/notifications/initialized':
      return send({ method: 'ui/notifications/tool-result', params: { content: [], _meta: { 'mcp-pose': JSON.parse(frame.dataset.config) } } });
    case 'ui/notifications/size-changed':
      if (mode === 'inline') frame.style.height = msg.params.height + 'px';
      return;
    case 'ui/request-display-mode':
      mode = frame.className = msg.params.mode;
      return answer({ mode });
    case 'resources/read':
      return answer({ contents: [{ uri: msg.params.uri, text: texts[msg.params.uri] ?? '' }] });
    case 'tools/call': {
      const { pose, guides } = msg.params.arguments;
      saved = JSON.stringify(pose);
      $('guides').replaceChildren(...Object.entries(guides).map(([name, { mimeType, data }]) => {
        const figure = document.createElement('figure'), img = new Image(), caption = document.createElement('figcaption');
        img.src = 'data:' + mimeType + ';base64,' + data; img.alt = caption.textContent = name; figure.append(img, caption);
        return figure;
      }));
      $('said').textContent = ''; $('out').hidden = false;
      return answer({ content: [{ type: 'text', text: '{}' }] });
    }
    case 'ui/message':
      $('said').textContent = msg.params.content[0].text;
      return answer({});
  }
});
for (const id of ['with', 'locale', 'theme', 'width']) $(id).addEventListener('change', open);
$('again').addEventListener('click', open);
open();
</script>
</body>
</html>
`;
writeFileSync(new URL('../dist/playground.html', import.meta.url), html);
console.log(`dist/playground.html: ${(html.length / 1048576).toFixed(2)} MiB`);
