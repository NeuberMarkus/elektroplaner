import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Programmversion: Nummer aus package.json + Bauzeitpunkt. Der Server liefert sie unter /api/version aus;
// geöffnete Browser/iPads merken daran, dass ein Update installiert wurde.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const builtAt = new Date().toISOString();
const BUILD = { version: pkg.version as string, builtAt };

const versionFile = (): Plugin => ({
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(BUILD) });
  },
});

export default defineConfig({
  root: 'client',
  plugins: [react(), versionFile()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
