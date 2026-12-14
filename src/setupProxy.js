const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = function(app) {
  app.use(
    '/api',
    createProxyMiddleware({
      target: process.env.NODE_RED_API_INTERNAL_URL || 'http://node-red:1880',
      changeOrigin: true,
    })
  );
};
