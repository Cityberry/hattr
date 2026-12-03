// The Hattr relay: a Worker on your own *.workers.dev that hands each
// WebSocket to your server's hattr-gate through a Cloudflare Tunnel (Workers
// VPC binding GATE). It never reads the bytes: they are end-to-end encrypted
// (Noise) between Hattr and the gate. Nothing listens on the server's ports.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    return env.GATE.fetch(new Request("http://127.0.0.1:8790" + url.pathname, request));
  },
};
