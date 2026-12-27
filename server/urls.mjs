export function requestBaseUrl(req, config) {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  const host = req.headers.host || `${config.host}:${req.socket.localPort}`;
  return `http://${host}`;
}
