// Render forwards public requests through its edge proxy. Trust one hop on
// Render only, unless the deployment explicitly overrides that setting.
export function trustedProxyHops(env = process.env) {
  if (env.TRUST_PROXY === '1') return 1;
  if (env.TRUST_PROXY === '0') return false;
  return env.RENDER === 'true' ? 1 : false;
}
