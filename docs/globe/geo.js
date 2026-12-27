// All public positions use decimal degrees (latitude, longitude), heights and lengths use metres.
export const WGS84 = Object.freeze({
  a: 6378137,
  inverseFlattening: 298.257223563,
  b: 6356752.314245179,
});
export const HOME = Object.freeze({ lat: 32, lon: 128 });
export const MIN_HEIGHT = 35;
export const MAX_HEIGHT = 80000000;
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function viewHeight(width, height, fovy) {
  // Fit the WGS84 equator inside the short screen dimension using the tangent to the limb.
  const fill = width < 700 ? 0.88 : 0.81;
  const halfAngle = Math.atan(fill * Math.min(1, width / height) * Math.tan(fovy / 2));
  return WGS84.a * (1 / Math.sin(halfAngle) - 1);
}

export function parseLatLon(text) {
  const parts = text
    .trim()
    .replaceAll('°', '')
    .split(/\s*[,，]\s*|\s+/);
  if (parts.length !== 2 || parts.some((s) => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)))
    return null;
  const [lat, lon] = parts.map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
export function distanceLabel(m) {
  const unit = m >= 1000 ? 'km' : 'm';
  const v = unit === 'km' ? m / 1000 : m;
  const digits = v < 10 ? 2 : v < 100 ? 1 : 0;
  return v.toLocaleString('en-US', { maximumFractionDigits: digits }) + ' ' + unit;
}
export function measureLabel(m) {
  const km = m >= 1000;
  return (
    (km ? m / 1000 : m).toLocaleString('en-US', { maximumFractionDigits: km ? 3 : 2 }) +
    (km ? ' km' : ' m')
  );
}
export function routeView(ellipsoid, a, b, fovy, aspect) {
  const { azi1, s12 } = ellipsoid.Inverse(a.lat, a.lon, b.lat, b.lon);
  const { lat2, lon2 } = ellipsoid.Direct(a.lat, a.lon, azi1, s12 / 2);
  const range = s12 / (1.35 * Math.tan(fovy / 2) * Math.min(1, aspect));
  return { lat: lat2, lon: lon2, height: clamp(range, 150, MAX_HEIGHT) };
}
export function geoText({ lat, lon }, precision = 5) {
  return [lat, lon]
    .map(
      (c, i) =>
        Math.abs(c).toFixed(precision) + '° ' + (i ? (c < 0 ? 'W' : 'E') : c < 0 ? 'S' : 'N'),
    )
    .join('   ');
}
export function plainCoords({ lat, lon }) {
  return lat.toFixed(6) + ', ' + lon.toFixed(6);
}
export function scaleStep(available) {
  const magnitude = 10 ** Math.floor(Math.log10(available));
  const normalized = available / magnitude;
  return (normalized >= 5 ? 5 : normalized >= 2 ? 2 : 1) * magnitude;
}
export function surfaceDistance(ellipsoid, a, b) {
  return ellipsoid.Inverse(a.lat, a.lon, b.lat, b.lon).s12;
}
export function geodesicPath(ellipsoid, a, b) {
  const { s12, azi1 } = ellipsoid.Inverse(a.lat, a.lon, b.lat, b.lon);
  const count = Math.max(1, Math.ceil(s12 / 40000));
  const path = [a];
  for (let i = 1; i < count; i++) {
    const { lat2, lon2 } = ellipsoid.Direct(a.lat, a.lon, azi1, (s12 * i) / count);
    path.push({ lat: lat2, lon: lon2 });
  }
  path.push(b);
  return path;
}
