import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** `import text from './file.gz'`: the file in base64, inside the page. */
const packed = {
  name: 'packed-data',
  enforce: 'pre',
  load(id) {
    if (id.endsWith('.gz')) return `export default ${JSON.stringify(readFileSync(id).toString('base64'))};`;
  },
};

// One self-contained HTML file: a chat program shows the page with no network.
export default defineConfig({
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [packed, viteSingleFile()],
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  test: { include: ['tests/unit/**/*.test.ts'] },
});
