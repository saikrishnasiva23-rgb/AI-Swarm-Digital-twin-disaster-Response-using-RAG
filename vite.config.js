import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { disasterApiPlugin } from './src/api/disasterApiPlugin.js';

// CesiumJS ships runtime assets (web workers, widget CSS, icons, third-party libs) as static
// files that must be reachable at CESIUM_BASE_URL. This tiny plugin serves them straight from
// node_modules in dev, and copies them into dist/cesium for production builds.
const CESIUM_ROOT = path.resolve('node_modules/cesium/Build/Cesium');
const CESIUM_DIRS = ['Assets', 'ThirdParty', 'Widgets', 'Workers'];
const MIME = {
  '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.xml': 'application/xml', '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

function cesiumStatic() {
  return {
    name: 'cesium-static',
    configureServer(server) {
      server.middlewares.use('/cesium', (req, res, next) => {
        const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
        const file = path.join(CESIUM_ROOT, rel);
        if (!file.startsWith(CESIUM_ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
          return next();
        }
        res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        fs.createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      const out = path.resolve('dist/cesium');
      for (const d of CESIUM_DIRS) {
        fs.cpSync(path.join(CESIUM_ROOT, d), path.join(out, d), { recursive: true });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode || 'development', process.cwd(), '');
  for (const [key, value] of Object.entries(env)) {
    if (value && (process.env[key] === undefined || process.env[key] === '')) {
      process.env[key] = value;
    }
  }

  return {
    cacheDir: path.resolve(process.env.LOCALAPPDATA || process.env.TEMP || 'node_modules/.vite', 'vite-puducherry-twin'),
    define: {
      CESIUM_BASE_URL: JSON.stringify('/cesium'),
    },
    plugins: [cesiumStatic(), disasterApiPlugin()],
    server: {
      port: 5173,
      strictPort: false,
      host: '127.0.0.1',
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 6000,
      sourcemap: false,
    },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.js'],
      testTimeout: 60000,
    },
  };
});
