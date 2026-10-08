import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// Dev-only: POST /__shot?name=x with a JPEG/PNG data URL body saves it to .shots/x.jpg|png (for automated visual checks).
const shotSaver = {
  name: 'shot-saver',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'shot').replace(/[^\w-]/g, '');
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const dir = path.resolve('.shots');
        fs.mkdirSync(dir, { recursive: true });
        const ext = body.startsWith('data:image/png') ? 'png' : 'jpg';
        fs.writeFileSync(path.join(dir, `${name}.${ext}`), Buffer.from(body.split(',')[1] || '', 'base64'));
        res.end('ok');
      });
    });
  },
};

export default defineConfig({
  plugins: [shotSaver],
  resolve: { dedupe: ['three'] },
  optimizeDeps: {
    include: [
      'three',
      'three/examples/jsm/loaders/GLTFLoader.js',
      'three/examples/jsm/loaders/DRACOLoader.js',
      'three/examples/jsm/utils/BufferGeometryUtils.js',
      'gsap',
      'lenis',
    ],
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      // the dive plus three lightweight quick-read pages (no Three.js on those)
      input: {
        main: path.resolve('index.html'),
        about: path.resolve('about.html'),
        projects: path.resolve('projects.html'),
        contact: path.resolve('contact.html'),
      },
      output: {
        // Three.js (the bulk of the JS) gets its own long-cached chunk; site code changes don't bust it.
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/gsap') || id.includes('node_modules/lenis')) return 'motion';
        },
      },
    },
  },
});
