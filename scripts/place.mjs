// Puts what the build made where the Python package reads it from: the page, and the body shapes,
// which the page asks for once it is open.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const at = path => new URL(`../${path}`, import.meta.url);
copyFileSync(at('dist/index.html'), at('python/mcp_pose/pose.html'));
writeFileSync(at('python/mcp_pose/shapes.txt'), readFileSync(at('src/data/shapes.json.gz')).toString('base64'));
for (const name of ['pose.html', 'shapes.txt'])
  console.log(`${name}: ${(readFileSync(at(`python/mcp_pose/${name}`)).length / 1048576).toFixed(2)} MiB`);
