// Test fixture: behave like Phusion Passenger (cPanel Node.js hosting): global marker, and listen() ignores the port and uses its own socket
global.PhusionPassenger = { configure() {} };
const http = require('http'); const orig = http.Server.prototype.listen;
http.Server.prototype.listen = function (...args) {
  console.log('[fake-passenger] listen called with', args.map((a) => typeof a).join(', '));
  const cb = args.find((a) => typeof a === 'function');
  return orig.call(this, Number(process.env.FAKE_PASSENGER_PORT), '127.0.0.1', cb);
};
