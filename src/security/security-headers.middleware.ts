type RequestLike = {
  secure?: boolean;
  headers?: Record<string, string | string[] | undefined>;
};
type ResponseLike = { setHeader(name: string, value: string): unknown };

export function securityHeaders(
  request: RequestLike,
  response: ResponseLike,
  next: () => void,
) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  response.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  const forwardedProto = request.headers?.['x-forwarded-proto'];
  const isHttps = request.secure === true ||
    (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https');
  if (isHttps) {
    response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}
