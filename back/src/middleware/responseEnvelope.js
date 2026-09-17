// Keep every API response traceable without changing existing data/message contracts.
// Existing clients can continue reading success/message/data unchanged.
export function responseEnvelope(req, res, next) {
  const originalJson = res.json.bind(res);
  res.json = payload => {
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      payload = {
        ...payload,
        endpoint: req.originalUrl,
        method: req.method,
        status: res.statusCode,
        requestId: payload.requestId || req.id,
      };
    }
    return originalJson(payload);
  };
  next();
}
