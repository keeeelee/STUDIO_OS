// Only probe fixed loopback endpoints. Do not proxy arbitrary requests or return upstream data.
const local = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

async function probe(address, validate, options = {}) {
  const signal = AbortSignal.timeout(3000);
  try {
    const response = await fetch('http://127.0.0.1:' + address, {
      ...options, redirect:'error', signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      return [401,403].includes(response.status) ? 'denied' : 'unexpected';
    }
    return validate(await response.json());
  } catch (e) {
    if (signal.aborted) return 'slow';
    return e?.cause?.code === 'ECONNREFUSED' ? 'offline' : 'unexpected';
  }
}

export default {
  name:'studio-local-status',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url !== '/studio-local-status') return next();
      const {host, origin, 'x-studio-user':uid} = req.headers;
      if (req.method !== 'POST' || !local.has(req.socket.remoteAddress) ||
          !/^(?:127\.0\.0\.1|localhost):\d+$/.test(host ?? '') ||
          origin !== 'http://' + host || typeof uid !== 'string' || !uuid.test(uid)) {
        res.writeHead(403).end();
        return;
      }
      const [worker,comfy,lm] = await Promise.all([
        probe('48731/health', result => result?.service !== 'studio-worker' ? 'unexpected'
          : result.sameAccount === true ? 'online' : 'account',
          {headers:{'x-studio-user':uid}}),
        probe('8188/system_stats', result => typeof result?.system?.comfyui_version === 'string'
          ? 'online' : 'unexpected'),
        probe('1234/v1/models', result => !Array.isArray(result?.data) ? 'unexpected'
          : result.data.some(m => /qwen[._-]?3[._-]?8b/i.test(m?.id)) ? 'online' : 'model'),
      ]);
      res.writeHead(200, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      res.end(JSON.stringify({worker,comfy,lm}));
    });
  },
};
