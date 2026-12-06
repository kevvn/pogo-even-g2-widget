import { defineConfig } from 'vite';
import { handleWidgetRequest } from './worker/controllers/widgetApiController.js';

function createLocalWidgetApiPlugin() {
  return {
    name: 'pogo-widget-local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || (!req.url.startsWith('/api/widget') && !req.url.startsWith('/api/health'))) {
          next();
          return;
        }
        try {
          const origin = `http://${req.headers.host || 'localhost:5173'}`;
          const webReq = new Request(`${origin}${req.url}`, {
            method: req.method || 'GET',
            headers: req.headers,
          });
          const webRes = await handleWidgetRequest(webReq);
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const text = await webRes.text();
          res.end(text);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: err?.message || 'Local API error' }));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [createLocalWidgetApiPlugin()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
