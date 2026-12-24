// End-to-end tests of the built page, in a real browser, framed by a stand-in chat program.
// Run `npm run build` first. Needs Playwright with Chromium. With words, runs only the tests that have them in the name.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { chatHtml } from './chat.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const page = read('dist/index.html');
const SHAPES = 'ui://test/shapes';
const POSE = 'pose://p1';
const shapes = read('python/mcp_pose/shapes.txt');
const person = JSON.parse(read('tests/fixtures/person.json'));
const hug = JSON.parse(read('tests/fixtures/hug.json'));
const only = process.argv.slice(2).join(' ');

const text = value => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
});
const opens = (more = {}) => ({
  ...text('{}'),
  _meta: {
    'mcp-pose': {
      version: 1,
      saveTool: { name: 'save_pose', arguments: { pose_id: 'p1' } },
      shapesResource: SHAPES,
      ...more,
    },
  },
});
const FULL = { message: { text: {} }, serverResources: {}, serverTools: {} };
const saves = { save_pose: text({ message: 'Kept by the server.' }) };

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
let failures = 0;

const queue = [];
const test = (name, options, body) => name.includes(only) && queue.push(() => run(name, options, body));

async function run(name, options, body) {
  const { width = 1000, height = 800, expectErrors = false, ...chat } = options;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 500, locale: 'en-US' });
  const outer = await context.newPage();
  const errors = [];
  outer.on('pageerror', error => errors.push(error.message));
  const html = chatHtml(page, {
    result: opens(),
    context: { theme: 'dark' },
    capabilities: FULL,
    resources: { [SHAPES]: shapes },
    tools: saves,
    ...chat,
  });
  try {
    if (chat.storage) {
      // only a page with an address has a storage
      await outer.route('http://chat.test/', route => route.fulfill({ contentType: 'text/html', body: html }));
      await outer.goto('http://chat.test/');
    } else await outer.setContent(html);
    const frame = await (await outer.$('#app')).contentFrame();
    await frame.waitForSelector('body[data-ready], #status.error', { state: 'attached', timeout: 60000 });
    if (!expectErrors) await frame.waitForSelector('#presets .tile', { timeout: 30000 });
    await body(frame, outer);
    assert.deepEqual(errors, []);
    console.log(`ok   ${name}`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${name}\n     ${error.stack.split('\n').slice(0, 6).join('\n     ')}`);
  } finally {
    await context.close();
  }
}

const status = frame => frame.waitForSelector('#status:not(:empty)').then(el => el.textContent());
const said = (frame, words) =>
  frame.waitForFunction(w => document.getElementById('status').textContent.includes(w), words);
/** Presses "Use this pose" and waits for the end of it. Answers with the arguments the save tool got. */
async function use(frame, outer) {
  await frame.click('#use');
  await frame.waitForSelector('#use:not([aria-busy])');
  await frame.waitForSelector('#status:not(:empty)');
  return (await outer.evaluate(() => window.calls)).findLast(call => call.name === 'save_pose')?.arguments;
}
/** Where a handle is in the picture, from 0 to 1 each way. */
const place = (frame, part) =>
  frame.evaluate(name => {
    const p = document.querySelector(`.point.${name}`).getBoundingClientRect();
    const f = document.getElementById('frame').getBoundingClientRect();
    return [(p.x + p.width / 2 - f.x) / f.width, (p.y + p.height / 2 - f.y) / f.height];
  }, part);
/** Waits for what a glide ends in: how long its frames take depends on the machine. */
async function until(holds, what) {
  for (const end = Date.now() + 15000; !(await holds()); await new Promise(done => setTimeout(done, 100)))
    assert.ok(Date.now() < end, what);
}
async function drag(frame, outer, selector, dx, dy) {
  const box = await (await frame.$(selector)).boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await outer.mouse.move(x, y);
  await outer.mouse.down();
  await outer.mouse.move(x + dx, y + dy, { steps: 8 });
  await outer.mouse.up();
  await frame.waitForTimeout(100);
}

test('a pose is made, saved and told to the chat', {}, async (frame, outer) => {
  const before = await place(frame, 'hand_l');
  await drag(frame, outer, '.point.hand_l', 40, -120);
  const after = await place(frame, 'hand_l');
  assert.ok(after[1] < before[1] - 0.1, 'the hand went up');
  const sent = await use(frame, outer);
  await outer.waitForFunction(() => window.said.length);
  assert.equal(await status(frame), 'Kept by the server.');
  assert.equal(sent.pose_id, 'p1');
  assert.deepEqual(sent.pose.size, [896, 1152]);
  assert.deepEqual(Object.keys(sent.guides), ['line', 'mesh', 'openpose']);
  for (const { mimeType, data } of Object.values(sent.guides)) {
    const png = Buffer.from(data, 'base64');
    assert.equal(mimeType, 'image/png');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [896, 1152]);
  }
  assert.deepEqual(await outer.evaluate(() => window.said), [
    { role: 'user', content: [{ type: 'text', text: 'The pose is ready. You can go on.' }] },
  ]);
  await frame.click('#undo');
  await until(async () => Math.abs((await place(frame, 'hand_l'))[1] - before[1]) < 0.01, 'undo brings the hand back');
});

test(
  'a chat that takes no message: the person is told what to do',
  { capabilities: { serverTools: {} }, tools: { save_pose: text({}) } },
  async (frame, outer) => {
    await use(frame, outer);
    await said(frame, 'Pose saved. Write');
    assert.equal((await outer.evaluate(() => window.said)).length, 0);
  },
);

test('the person says no to the message', { refuseMessage: true }, async (frame, outer) => {
  await use(frame, outer);
  assert.equal(await status(frame), 'Kept by the server.');
});

test('an empty message says nothing', { result: opens({ message: '' }) }, async (frame, outer) => {
  await use(frame, outer);
  assert.equal((await outer.evaluate(() => window.said)).length, 0);
});

test('a chat that calls no tools', { tools: {} }, async (frame, outer) => {
  await use(frame, outer);
  assert.match(await status(frame), /did not pass the pose on/);
  assert.equal((await outer.evaluate(() => window.said)).length, 0);
});

test('a server that refuses', { tools: { save_pose: text({ error: 'No room.' }) } }, async (frame, outer) => {
  await use(frame, outer);
  assert.match(await status(frame), /No room\./);
});

const stored = { version: 1, ...JSON.parse(read('src/data/poses.json')).run };
test(
  'a saved pose is opened again',
  { result: opens({ poseResource: POSE }), resources: { [SHAPES]: shapes, [POSE]: JSON.stringify(stored) } },
  async (frame, outer) => {
    const again = (await use(frame, outer)).pose;
    const flat = ({ size, camera, figures }) =>
      JSON.parse(
        JSON.stringify({ size, camera, figures }, (_, v) => (typeof v === 'number' ? Math.round(v * 500) / 500 : v)),
      );
    assert.deepEqual(flat(again), flat(stored));
  },
);

test(
  'the people of a picture fall where they are in it',
  { result: opens({ sizes: [person.size], points: person.points }) },
  async (frame, outer) => {
    const [w, h] = person.size;
    const focal = Math.hypot(w, h);
    const joints = person.points.people[0];
    let sum = 0;
    const marks = { head: null, hand_l: 'wrist_l', hand_r: 'wrist_r', foot_l: 'ankle_l', foot_r: 'ankle_r' };
    for (const [part, joint] of Object.entries(marks)) {
      if (!joint) continue;
      const [x, y, z] = joints[joint];
      const at = await place(frame, part);
      sum += Math.hypot(at[0] * w - (w / 2 - (focal * x) / z), at[1] * h - (h / 2 + (focal * y) / z));
    }
    assert.ok(sum / 4 < 0.05 * focal, `mean error ${sum / 4} px`);
    assert.equal(await frame.isVisible('#shape'), false, 'one size: nothing to pick');
    assert.deepEqual((await use(frame, outer)).pose.size, person.size);
  },
);

test(
  'two people who hug stand each where the picture has them',
  { result: opens({ sizes: [hug.size], points: hug.points }) },
  async (frame, outer) => {
    const [w, h] = hug.size;
    const sent = await use(frame, outer);
    // each person has a colour in the shaded guide: green, and purple
    const seen = await outer.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      const g = canvas.getContext('2d');
      g.drawImage(img, 0, 0);
      const { data: px } = g.getImageData(0, 0, img.width, img.height);
      const sums = [0, 0, 0, 0];
      for (let i = 0; i < px.length; i += 4) {
        if (px[i] + px[i + 1] + px[i + 2] < 90) continue;
        const who = px[i + 1] > px[i] ? 0 : 2;
        sums[who] += (i / 4) % img.width;
        sums[who + 1]++;
      }
      return [sums[0] / sums[1], sums[2] / sums[3]];
    }, sent.guides.mesh.data);
    const hips = hug.points.people.map(p => {
      const [l, r] = [p.hip_l, p.hip_r].map(at => w / 2 - (Math.hypot(w, h) * at[0]) / at[2]);
      return (l + r) / 2;
    });
    hips.forEach((x, i) => assert.ok(Math.abs(seen[i] - x) < 45, `person ${i + 1} at ${seen[i]}, not ${x}`));
  },
);

test(
  'the picture it came from is shown behind',
  {
    result: opens({ imageTool: { name: 'picture' } }),
    tools: {
      ...saves,
      picture: {
        content: [
          {
            type: 'image',
            mimeType: 'image/png',
            data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
          },
        ],
      },
    },
  },
  async frame => {
    await frame.waitForSelector('#original:not([hidden])');
    assert.equal(await frame.isVisible('#picture'), true);
    await frame.click('#original');
    await frame.waitForFunction(() => getComputedStyle(document.getElementById('picture')).opacity === '0');
  },
);

test('the body changes with the shapes', {}, async (frame, outer) => {
  await frame.click('[data-who="0"]');
  await frame.click('#fit-body');
  await frame.fill('[data-measure=weight]', '1');
  await frame.waitForTimeout(600);
  const { pose } = await use(frame, outer);
  assert.equal(pose.figures[0].body.weight, 1);
});
test('without the shapes only the drawing changes', { capabilities: { message: {} } }, async frame => {
  await frame.click('[data-who="0"]');
  await frame.click('#fit-body');
  assert.equal(await frame.isVisible('[data-measure=weight]'), false);
  assert.equal(await frame.isVisible('[data-measure=head]'), true);
  await frame.click('#unfit');
  assert.equal(await frame.isVisible('#fit-body'), true);
});

for (const [width, locale] of [
  [320, 'en'],
  [360, 'pt-BR'],
  [390, 'pt-BR'],
  [768, 'en'],
  [1280, 'pt-BR'],
])
  test(`everything fits at ${width} px in ${locale}`, { width, context: { locale } }, async frame => {
    await frame.click('#add');
    await frame.waitForTimeout(600);
    const cut = await frame.evaluate(() =>
      [...document.querySelectorAll('#bar button, #camtools button, #guide, #dock')].flatMap(el => {
        const r = el.getBoundingClientRect();
        return !el.checkVisibility() ||
          (r.left >= 0 &&
            r.right <= innerWidth + 0.5 &&
            el.scrollWidth <= el.clientWidth + (el.id === 'dock' ? 9999 : 1))
          ? []
          : [el.id || el.className];
      }),
    );
    assert.deepEqual(cut, []);
    const [first, last] = await frame.evaluate(() =>
      ['#people', '#use'].map(s => document.querySelector(s).getBoundingClientRect()).map(r => [r.left, r.right]),
    );
    assert.ok(first[1] < last[0], 'the bar does not pile up');
    assert.equal(await frame.evaluate(() => document.documentElement.lang), locale);
  });

test('the whole window and back', {}, async (frame, outer) => {
  await frame.click('#expand');
  await outer.waitForFunction(() => window.mode === 'fullscreen');
  await frame.waitForSelector('[data-expanded=true]');
  await frame.click('#expand');
  await outer.waitForFunction(() => window.mode === 'inline');
});

test(
  'the wheel scrolls the conversation until the person works on the mannequin',
  { height: 500 },
  async (frame, outer) => {
    await outer.mouse.move(500, 250);
    await outer.mouse.wheel(0, 60);
    await outer.waitForFunction(() => scrollY > 0);
    await outer.mouse.click(300, 200);
    const at = await outer.evaluate(() => scrollY);
    await outer.mouse.wheel(0, 60);
    await frame.waitForTimeout(500);
    assert.equal(await outer.evaluate(() => scrollY), at);
  },
);

test('the wheel over the poses scrolls the conversation', { width: 800, height: 500 }, async (frame, outer) => {
  await outer.evaluate(() => scrollTo(0, 300));
  const { x, y, height } = await (await frame.$('#dock')).boundingBox();
  await outer.mouse.move(x + 200, y + height / 2);
  const at = await outer.evaluate(() => scrollY);
  await outer.mouse.wheel(0, -100);
  await outer.waitForFunction(was => scrollY < was, at);
});

test('two people', {}, async (frame, outer) => {
  await frame.click('#add');
  await frame.waitForTimeout(600);
  assert.equal((await use(frame, outer)).pose.figures.length, 2);
});

test('a config that is wrong', { expectErrors: true, result: opens({ guides: ['depth'] }) }, async frame => {
  assert.match(await status(frame), /could not be opened/);
});
test('a tool that failed', { expectErrors: true, result: { ...text('No such pose.'), isError: true } }, async frame => {
  assert.match(await status(frame), /No such pose\./);
});

test('a tool that was stopped', { expectErrors: true, cancelled: true }, async frame => {
  assert.match(await status(frame), /stopped before the editor opened/);
});

test(
  'an error inside the structured content of a server library',
  {
    tools: {
      save_pose: { ...text({ error: 'Disk full.' }), structuredContent: { result: '{"error": "Disk full."}' } },
    },
  },
  async (frame, outer) => {
    await use(frame, outer);
    assert.match(await status(frame), /not saved\. Disk full\./);
    assert.equal((await outer.evaluate(() => window.said)).length, 0);
  },
);
test(
  'a saved pose that does not open is told',
  { result: opens({ poseResource: POSE }), resources: { [SHAPES]: shapes, [POSE]: '{"version": 9}' } },
  async frame => assert.match(await status(frame), /did not open/),
);
test('what to do next stays until the pose changes', { capabilities: {} }, async (frame, outer) => {
  await use(frame, outer);
  await said(frame, 'Kept by the server.');
  await frame.waitForTimeout(7500);
  assert.equal(await status(frame), 'Kept by the server.');
  await drag(frame, outer, '.point.hand_l', 20, -60);
  await frame.waitForSelector('#status:empty', { state: 'attached' });
});
test('the button is back while the chat asks about the message', { silent: ['ui/message'] }, async (frame, outer) => {
  await use(frame, outer);
  assert.equal(await status(frame), 'Kept by the server.');
  assert.equal(await frame.getAttribute('#use', 'aria-label'), 'Use this pose');
});

/** Shows the page anew, as a chat program does when the user comes back; `change` is made to the options first. */
async function comeBack(outer, change = () => {}) {
  await outer.evaluate(change);
  await outer.evaluate(() => {
    const frame = document.getElementById('app');
    frame.srcdoc = `${frame.srcdoc} `;
  });
  await outer.waitForTimeout(300);
  const frame = await (await outer.$('#app')).contentFrame();
  await frame.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 });
  await frame.waitForSelector('#presets .tile', { timeout: 30000 });
  await frame.waitForTimeout(300);
  return frame;
}
test(
  'what is not saved comes back, until the server has another pose',
  { storage: true, result: opens({ poseResource: POSE }), resources: { [SHAPES]: shapes, [POSE]: '' } },
  async (frame, outer) => {
    await drag(frame, outer, '.point.hand_l', 40, -120);
    const made = await place(frame, 'hand_l');
    frame = await comeBack(outer);
    const back = await place(frame, 'hand_l');
    assert.ok(Math.hypot(back[0] - made[0], back[1] - made[1]) < 0.01, 'the pose came back');
    await outer.evaluate(pose => (options.resources['pose://p1'] = pose), JSON.stringify(stored));
    frame = await comeBack(outer);
    const other = await place(frame, 'hand_l');
    assert.ok(Math.hypot(other[0] - made[0], other[1] - made[1]) > 0.05, 'the newer pose is open');
  },
);

const got = [];
const server = createServer((request, response) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
  if (request.method === 'OPTIONS') return response.writeHead(204, headers).end();
  let body = '';
  request.on('data', part => (body += part));
  request.on('end', () => {
    got.push(JSON.parse(body));
    response.writeHead(200, headers).end('{}');
  });
}).listen(0, '127.0.0.1');
await new Promise(done => server.once('listening', done));
const address = `http://127.0.0.1:${server.address().port}`;
test(
  'the pose goes straight to the server',
  { connect: address, result: opens({ saveUrl: `${address}/p1` }) },
  async (frame, outer) => {
    assert.equal(await use(frame, outer), undefined, 'the save tool is not called');
    assert.deepEqual(Object.keys(got[0]), ['pose', 'guides']);
  },
);
test(
  'an address the chat closes: the save tool gets the pose',
  { result: opens({ saveUrl: `${address}/p1` }) },
  async (frame, outer) => {
    assert.ok((await use(frame, outer)).pose);
    await said(frame, 'Kept by the server.');
  },
);

// a few at a time: each draws in 3D without a graphics card
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let next; (next = queue.shift());) await next();
  }),
);
server.close();
await browser.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
