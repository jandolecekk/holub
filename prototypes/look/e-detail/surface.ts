/**
 * Everything the shader adds to a tile: crisp photo, windows with depth, roof tiles, paving, plaster and stone.
 * Expects from outside: vWorld (metres), uPhoto, uWindows, uNoise, cameraPosition, SUN, towardsSun, horizonColor.
 * Written without `inout` and matrices, so the same text also compiles as C++ for checking pictures without a graphics card.
 */
export const surfaceGlsl = /* glsl */ `
struct Surface { vec3 color; vec3 normal; vec3 glow; float shine; float gloss; float open; float sun; };
Surface sf;
// Steps of the place and of the photo (in dots) from one pixel to the next.
vec3 stepX, stepY; vec2 dotX, dotY;
// Slope of brightness in the photo, per dot. Set by crispPhoto.
vec2 photoSlope;

/** smoothstep that may also run downwards, which GLSL leaves undefined. */
float ramp(float from, float to, float v) { float t = clamp((v - from) / (to - from), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float hash2(vec2 p) { vec3 q = fract(vec3(p.x, p.y, p.x) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, vec3(q.y, q.z, q.x) + 33.33); return fract((q.x + q.y) * q.z); }
float lightOf(vec3 c) { return dot(c, vec3(0.25, 0.60, 0.15)); }
/** How many metres one pixel covers along a direction. */
float pixelAlong(vec3 d) { return abs(dot(stepX, d)) + abs(dot(stepY, d)) + 1e-5; }

/** The evening sky without clouds, for reflections. */
vec3 skyAt(vec3 d) {
  float up = max(d.y, 0.0), side = towardsSun(d);
  vec3 middle = mix(vec3(0.27, 0.23, 0.42), vec3(0.88, 0.42, 0.29), side * side * sqrt(side));
  vec3 c = mix(horizonColor(side), middle, ramp(0.0, 0.22, up));
  c = mix(c, vec3(0.10, 0.17, 0.38), ramp(0.12, 0.75, up));
  float near = max(dot(d, SUN), 0.0);
  return c + vec3(1.0, 0.42, 0.12) * (pow(near, 14.0) * 0.45 + pow(near, 180.0) * 1.3);
}

/**
 * Up close the photo is enlarged along its own edges: twelve dots around, weighted by a kernel that is stretched
 * along the edge and narrow across it, then sharpened without overshooting. Further off its mipmaps do the work.
 */
vec3 crispPhoto(vec2 uv) {
  vec3 plain = texture2D(uPhoto, uv).rgb;
  photoSlope = vec2(0.0);
  float near = 1.0 - ramp(0.55, 1.0, max(length(dotX), length(dotY)));
  if (near <= 0.0) return plain;
  ivec2 size = textureSize(uPhoto, 0), last = size - ivec2(1);
  vec2 p = uv * vec2(size) - 0.5, base = floor(p), f = p - base;
  ivec2 b = ivec2(base);
  vec3 c[16]; float l[16];
  for (int i = 0; i < 16; i++) {
    c[i] = texelFetch(uPhoto, clamp(b + ivec2((i & 3) - 1, (i >> 2) - 1), ivec2(0), last), 0).rgb;
    l[i] = sqrt(lightOf(c[i]));
  }
  float xx = 0.0, yy = 0.0, xy = 0.0;
  for (int k = 0; k < 4; k++) {
    int at = 5 + (k & 1) + (k >> 1) * 4;
    float gx = l[at + 1] - l[at - 1], gy = l[at + 4] - l[at - 4];
    float w = ((k & 1) == 1 ? f.x : 1.0 - f.x) * ((k >> 1) == 1 ? f.y : 1.0 - f.y);
    xx += gx * gx * w; yy += gy * gy * w; xy += gx * gy * w; photoSlope += vec2(gx, gy) * w * 0.5;
  }
  float turn = sqrt((xx - yy) * (xx - yy) + 4.0 * xy * xy), edge = ramp(0.02, 0.12, sqrt(xx + yy)) * (turn / (xx + yy + 1e-5));
  vec2 across = turn < 1e-6 ? vec2(1.0, 0.0) : normalize(vec2(xx - yy + turn + 1e-6, 2.0 * xy + 1e-7));
  if (xx - yy + turn < 1e-5) across = vec2(0.0, 1.0);
  vec3 sum = vec3(0.0), soft = vec3(0.0); float weight = 0.0;
  for (int i = 0; i < 16; i++) {
    vec2 d = vec2(float((i & 3) - 1), float((i >> 2) - 1)) - f;
    float u = dot(d, across), v = dot(d, vec2(-across.y, across.x)) * mix(1.0, 0.5, edge), x = min(u * u + v * v, 4.0);
    float a = 0.4 * x - 1.0, q = 0.25 * x - 1.0, w = (1.5625 * a * a - 0.5625) * q * q;
    sum += c[i] * w; weight += w; soft += c[i];
  }
  sum /= max(weight, 0.05); soft /= 16.0;
  sum += (sum - soft) * 0.55;
  vec3 low = min(min(c[5], c[6]), min(c[9], c[10])), high = max(max(c[5], c[6]), max(c[9], c[10]));
  return mix(plain, clamp(sum, low * 0.92, high * 1.08), near);
}

// ---------------------------------------------------------------- windows

vec2 winAt, winHalf; float winNumber, winArch;

/** Is there a window near this dot? Reads the four dots around, because mixing two windows would make nonsense. */
bool findWindow(vec2 uv) {
  ivec2 size = textureSize(uWindows, 0), last = size - ivec2(1);
  vec2 p = uv * vec2(size) - 0.5, f = fract(p);
  ivec2 b = ivec2(floor(p));
  vec4 a = texelFetch(uWindows, clamp(b, ivec2(0), last), 0);
  if (a.a == 0.0) return false;
  vec4 c = texelFetch(uWindows, clamp(b + ivec2(1, 0), ivec2(0), last), 0), d = texelFetch(uWindows, clamp(b + ivec2(0, 1), ivec2(0), last), 0), e = texelFetch(uWindows, clamp(b + ivec2(1, 1), ivec2(0), last), 0);
  if (abs(a.a - c.a) + abs(a.a - d.a) + abs(a.a - e.a) > 0.001) return false;
  float code = floor(a.b * 255.0 + 0.5), number = floor(a.a * 255.0 + 0.5);
  winHalf = vec2(0.5 + 0.14 * floor(code / 16.0), 0.65 + 0.2 * mod(code, 16.0)) * 0.5;
  winArch = mod(number, 2.0); winNumber = floor(number * 0.5);
  vec2 place = mix(mix(vec2(a.r, a.g), vec2(c.r, c.g), f.x), mix(vec2(d.r, d.g), vec2(e.r, e.g), f.x), f.y) * 2.0 - 1.0;
  winAt = place * (winHalf + 0.35);
  return true;
}
/** Distance to the edge of the opening, negative inside. */
float openingEdge(vec2 p) {
  vec2 q = abs(p) - winHalf;
  if (winArch > 0.5 && p.y > winHalf.y - winHalf.x) return length(vec2(p.x, p.y - winHalf.y + winHalf.x)) - winHalf.x;
  return max(q.x, q.y);
}

/** Opening 16 cm deep with reveals, frame, bars and glass that mirrors the sky. Follows the ray into the wall. */
void drawWindow(vec3 wall, vec3 view) {
  const float DEPTH = 0.16;
  vec3 right = vec3(wall.z, 0.0, -wall.x);
  float px = max(pixelAlong(right), pixelAlong(vec3(0.0, 1.0, 0.0))), outside = openingEdge(winAt), cover = clamp(0.5 - outside / px, 0.0, 1.0);
  vec3 plaster = sf.color;
  // A trim of lighter plaster, and a sill with a line of shadow below it.
  float fineness = 1.0 - ramp(0.03, 0.10, px);
  float trim = ramp(0.15 + px, 0.15, outside);
  sf.color = mix(sf.color, plaster * 1.13 + 0.012, trim * 0.8);
  float rim = ramp(0.02 + px, 0.0, abs(outside - 0.155)) * fineness;
  sf.color *= 1.0 - 0.28 * rim;
  float below = -winHalf.y - winAt.y, wide = ramp(winHalf.x + 0.12 + px, winHalf.x + 0.12, abs(winAt.x));
  float sill = ramp(-px, 0.0, below) * ramp(0.09 + px, 0.09, below) * wide, under = ramp(0.09, 0.09 + px, below) * ramp(0.24, 0.09, below) * wide;
  sf.color = mix(sf.color, plaster * 1.22 + 0.015, sill * 0.9);
  sf.open *= 1.0 - 0.45 * under; sf.sun *= 1.0 - 0.6 * under;
  if (cover <= 0.0) return;

  float into = max(-dot(view, wall), 0.12);
  vec2 slant = vec2(dot(view, right), view.y) / into, at = winAt + slant * DEPTH;
  float edge = openingEdge(at), side = ramp(-px, px * 0.2, edge), sunInto = dot(SUN, wall);
  // Where a sunbeam to this point comes through the opening.
  float beam = 0.0;
  if (sunInto > 0.02) beam = ramp(0.02, -0.02, openingEdge(at + vec2(dot(SUN, right), SUN.y) / sunInto * DEPTH));

  float per = floor(vWorld.x / 34.0) * 7.0 + floor(vWorld.z / 34.0) * 13.0, brown = step(0.72, hash1(per + 3.0));
  vec3 wood = mix(vec3(0.34, 0.32, 0.28), vec3(0.09, 0.055, 0.035), brown);
  float cross1 = winHalf.x > 0.36 ? ramp(0.035 + px * 0.5, 0.035 - px * 0.5, abs(at.x)) : 0.0;
  float level = winHalf.y * 0.38, cross2 = winHalf.y > 0.55 ? ramp(0.035 + px * 0.5, 0.035 - px * 0.5, abs(at.y - level)) : 0.0;
  float bar = winHalf.y > 0.55 && at.y < level ? ramp(0.013 + px * 0.5, 0.013 - px * 0.5, abs(at.y - (level - winHalf.y) * 0.5)) * 0.8 : 0.0;
  float frame = max(ramp(-0.065 - px * 0.5, -0.065 + px * 0.5, edge), max(max(cross1, cross2), bar));

  // Every casement hangs a little differently, so each one mirrors another piece of sky.
  float leaf = winNumber * 5.0 + (at.x > 0.0 ? 1.0 : 0.0) + (at.y > level ? 2.0 : 0.0);
  vec3 tilt = right * (hash1(leaf) - 0.5) * 0.14 + vec3(0.0, (hash1(leaf + 0.37) - 0.5) * 0.10, 0.0), pane = normalize(wall + tilt), mirrored = reflect(view, pane);
  float facing = max(-dot(view, pane), 0.0), mirror = 0.10 + 0.90 * pow(1.0 - facing, 5.0);
  // Low down the houses opposite stand in the way of the sky.
  vec3 street = mix(vec3(0.075, 0.06, 0.07), vec3(0.40, 0.21, 0.11), towardsSun(-mirrored) * 0.6);
  float roofs = 0.16 + 0.12 * textureLod(uNoise, vec2(mirrored.x, mirrored.z) * 0.7, 0.0).b;
  vec3 seen = mix(street, skyAt(mirrored), ramp(roofs - 0.05, roofs + 0.05, mirrored.y));
  seen = mix(seen, vec3(lightOf(seen)) * vec3(0.95, 0.98, 1.10), 0.45);
  // Rooms: mostly dark, some with a curtain, a few with the light on.
  float lit = step(0.93, hash1(winNumber + 0.71)), curtain = step(0.62, hash1(winNumber + 0.13)) * ramp(0.35, 0.6, abs(at.x) / winHalf.x + (at.y < level * 0.2 ? 0.25 : 0.0));
  float folds = 0.86 + 0.14 * sin(at.x * 70.0) * fineness;
  vec3 room = mix(vec3(0.018, 0.016, 0.016), vec3(0.11, 0.10, 0.09) * folds, curtain * 0.7);
  vec3 lamp = lit * vec3(1.15, 0.56, 0.18) * (0.35 + 0.4 * curtain * folds + 0.35 * ramp(-winHalf.y, winHalf.y, at.y));

  float corner = mix(0.5, 1.0, ramp(0.0, 0.3, -edge));
  vec3 color = mix(room, wood, frame), glow = (seen * mirror + lamp * (1.0 - mirror)) * (1.0 - frame);
  vec3 facingSide = wall; float open = corner * 0.9, sun = beam;
  if (side > 0.0) {
    // The ray met the reveal before the glass.
    vec2 q = abs(at) - winHalf;
    vec3 reveal = q.x > q.y ? right * (at.x > 0.0 ? -1.0 : 1.0) : vec3(0.0, at.y > 0.0 ? -1.0 : 1.0, 0.0);
    color = mix(color, plaster * 0.95, side); glow *= 1.0 - side; open = mix(open, 0.6, side); sun = mix(sun, 1.0, side);
    facingSide = normalize(mix(wall, reveal, side * 0.9));
  }
  sf.color = mix(sf.color, color, cover); sf.glow = mix(sf.glow, glow, cover); sf.open = mix(sf.open, open, cover); sf.sun = mix(sf.sun, sun, cover);
  sf.normal = normalize(mix(sf.normal, facingSide, cover)); sf.shine = mix(sf.shine, 0.0, cover);
}

// ---------------------------------------------------------------- roofs

/** Beaver-tail tiles (kind 3), slate (4) or sheets of copper with seams (5), laid along the slope. */
void drawRoof(vec3 plane, float kind, float amount) {
  vec3 down = normalize(plane * plane.y - vec3(0.0, 1.0, 0.0)), along = cross(plane, down);
  float u = dot(vWorld, along), v = dot(vWorld, down), pu = pixelAlong(along), pv = pixelAlong(down);
  // Weather: patches of darker and lighter tiles, streaks down the slope. Stays visible from afar.
  vec4 broad = texture2D(uNoise, vec2(u, v) * 0.045), streak = texture2D(uNoise, vec2(u * 0.35, v * 0.05));
  float weather = 0.80 + 0.26 * broad.b + 0.18 * streak.a;
  if (kind > 4.5) {
    float seam = abs(fract(u / 0.55) - 0.5) * 0.55, seen = 1.0 - ramp(0.03, 0.12, pu), ridge = ramp(0.235, 0.26, seam) * seen * amount;
    sf.normal = normalize(sf.normal + along * (fract(u / 0.55) > 0.5 ? -0.7 : 0.7) * ridge);
    sf.color *= mix(1.0, weather * (1.0 + 0.15 * ridge), amount); sf.shine = 0.05 * amount; sf.gloss = 24.0;
    return;
  }
  bool slate = kind > 3.5;
  float wide = slate ? 0.24 : 0.18, tall = slate ? 0.17 : 0.155, row = floor(v / tall);
  float x = u / wide + 0.5 * mod(row, 2.0), column = floor(x), ex = fract(x) - 0.5, fv = fract(v / tall);
  float seenU = 1.0 - ramp(0.15, 0.5, pu / wide), seenV = 1.0 - ramp(0.15, 0.5, pv / tall), seen = seenU * seenV;
  float bow = slate ? 0.0 : 1.3 * ex * ex, end = 1.0 - bow, soft = clamp(pv / tall, 0.02, 0.5);
  float past = ramp(end - soft, end + soft * 0.5, fv);              // beyond the round end: the tile below
  float lip = ramp(end - 0.16 - soft, end - 0.03, fv) * (1.0 - past); // the round end itself
  float shade = max(past, ramp(0.22, 0.0, fv) * 0.75);              // shadow the tile above throws
  float tone = hash2(vec2(column, row)), old = step(0.90, hash2(vec2(row, column) + 17.0));
  float gap = ramp(0.44, 0.5, abs(ex)) * seenU;
  vec3 tint = slate ? vec3(0.85 + 0.3 * tone) : mix(vec3(0.80 + 0.38 * tone, 0.78 + 0.34 * tone, 0.80 + 0.3 * tone), vec3(0.58, 0.60, 0.66), old);
  sf.color *= mix(vec3(1.0), weather * mix(vec3(0.95), tint, seen) * (1.0 - 0.45 * gap) * mix(0.86, 1.0 - 0.50 * shade, seenV), amount);
  sf.normal = normalize(sf.normal + (along * (ex * 0.35 + (tone - 0.5) * 0.12) * seenU + down * (lip * 0.8 - 0.10) * seenV) * amount * (slate ? 0.5 : 1.0));
  sf.sun *= 1.0 - 0.35 * shade * seenV * amount; sf.shine = (slate ? 0.06 : 0.025) * amount; sf.gloss = slate ? 40.0 : 14.0;
}

// ---------------------------------------------------------------- paving

/** Granite setts of about 10 cm with round heads, uneven rows and sand between them. Each direction fades on its own. */
void drawPaving(vec3 view) {
  const float SIZE = 0.108;
  vec2 p = vec2(vWorld.x * 0.966 + vWorld.z * 0.259, vWorld.z * 0.966 - vWorld.x * 0.259);
  float pu = pixelAlong(vec3(0.966, 0.0, 0.259)) / SIZE, pv = pixelAlong(vec3(-0.259, 0.0, 0.966)) / SIZE;
  vec4 broad = texture2D(uNoise, p * 0.031), patchy = texture2D(uNoise, p * 0.17 + 0.4), grit = texture2D(uNoise, p * 2.3), mid = texture2D(uNoise, p * 0.63);
  p += (vec2(broad.r, broad.g) - 0.5) * 0.5 + (vec2(patchy.r, patchy.g) - 0.5) * 0.06;
  float y = p.y / SIZE, row = floor(y), x = p.x / SIZE * (0.92 + 0.16 * hash1(row + 0.5)) + hash1(row) * 9.0, column = floor(x);
  // Stones of uneven width: the joint between two of them moves.
  float moveLeft = (hash2(vec2(column, row)) - 0.5) * 0.3, moveRight = (hash2(vec2(column + 1.0, row)) - 0.5) * 0.3, fx = fract(x);
  float ex = clamp((fx - moveLeft) / (1.0 + moveRight - moveLeft) * 2.0 - 1.0, -1.1, 1.1), ey = fract(y) * 2.0 - 1.0;
  float seenU = 1.0 - ramp(0.14, 0.48, pu), seenV = 1.0 - ramp(0.14, 0.48, pv), seen = seenU * seenV;
  float number = hash2(vec2(column, row) + 5.0), other = hash2(vec2(row, column) + 11.0);
  float bx = abs(ex), by = abs(ey), jointU = ramp(0.74, 1.0, bx) * seenU * (0.3 + 0.7 * seenV), jointV = ramp(0.76, 1.0, by) * seenV * (0.3 + 0.7 * seenU), joint = max(jointU, jointV);
  // Slopes of a round head, steepest at its edge.
  float sx = ex * bx * bx, sy = ey * by * by;
  vec3 bump = vec3(0.966, 0.0, 0.259) * (sx * 0.75 * seenU * (0.3 + 0.7 * seenV) + (number - 0.5) * 0.20 * seen) + vec3(-0.259, 0.0, 0.966) * (sy * 0.75 * seenV * (0.3 + 0.7 * seenU) + (other - 0.5) * 0.20 * seen);
  float close = 1.0 - ramp(0.004, 0.02, max(pu, pv) * SIZE);
  bump += vec3(grit.r - 0.5, 0.0, grit.g - 0.5) * 0.7 * close + vec3(patchy.r + mid.r - 1.0, 0.0, patchy.g + mid.g - 1.0) * 0.28;
  sf.normal = normalize(sf.normal + bump);
  // Granite: grey with bluish, pinkish and dark stones.
  vec3 granite = mix(vec3(0.93, 0.98, 1.06), vec3(1.10, 0.98, 0.90), other) * (0.66 + 0.62 * number);
  float worn = (0.74 + 0.30 * broad.b + 0.30 * patchy.b) * (0.70 + 0.60 * mid.a);
  sf.color *= worn * mix(vec3(0.94), granite, seen) * mix(1.0, 0.78 + 0.44 * grit.a, close);
  sf.color = mix(sf.color, sf.color * vec3(0.36, 0.33, 0.30), joint * 0.85) * (1.0 - 0.13 * (1.0 - seenU)) * (1.0 - 0.13 * (1.0 - seenV));
  sf.open *= 1.0 - 0.45 * joint;
  // The low sun reaches only the heads of the stones; seen from afar their lit sides still make the ground lighter.
  sf.sun *= mix(1.45, 1.0 - 0.75 * joint, max(seenU, seenV));
  // Polished by feet: at a flat angle it mirrors the sky.
  float flatView = pow(1.0 - clamp(-dot(view, sf.normal), 0.0, 1.0), 5.0), polish = 0.35 + 0.65 * number * seen;
  vec3 mirrored = reflect(view, normalize(mix(sf.normal, vec3(0.0, 1.0, 0.0), 0.6)));
  sf.glow += skyAt(vec3(mirrored.x, abs(mirrored.y) + 0.06, mirrored.z)) * flatView * 0.30 * polish * (1.0 - joint) * (0.5 + broad.b);
  sf.shine = 0.05 * (1.0 - joint); sf.gloss = 30.0 + 60.0 * other;
}

// ---------------------------------------------------------------- walls and the rest

/** Relief read from the photo itself, grain of plaster, and courses of cut stone where the wall is dark stone. */
void drawWall(float stone, float ground, float amount) {
  float px = max(length(stepX), length(stepY)), close = 1.0 - ramp(0.008, 0.05, px);
  vec3 n = abs(sf.normal), face = sf.normal;
  vec2 p = n.y > 0.7 ? vec2(vWorld.x, vWorld.z) : n.x > n.z ? vec2(vWorld.z, vWorld.y) : vec2(vWorld.x, vWorld.y);
  vec4 broad = texture2D(uNoise, p * 0.09), coarse = texture2D(uNoise, p * 0.41), grain = texture2D(uNoise, p * 2.1 + 0.3);
  // Brighter means further out: good enough for ledges, joints and ornament.
  vec2 rise = vec2(dot(photoSlope, dotX), dot(photoSlope, dotY));
  vec3 r1 = cross(stepY, face), r2 = cross(face, stepX);
  float whole = dot(stepX, r1), depth = 0.03 * amount;
  vec3 lean = (r1 * rise.x + r2 * rise.y) * (whole < 0.0 ? -1.0 : 1.0) / max(abs(whole), 1e-9) * depth;
  float steep = length(lean); if (steep > 0.6) lean *= 0.6 / steep;
  vec3 a = n.y > 0.7 ? vec3(1.0, 0.0, 0.0) : n.x > n.z ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), b = n.y > 0.7 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  vec3 bump = (a * (grain.r + coarse.r - 1.0) + b * (grain.g + coarse.g - 1.0)) * close * mix(0.35, 0.9, stone);
  sf.color *= (0.90 + 0.20 * broad.b) * mix(1.0, (0.80 + 0.40 * coarse.a) * (0.78 + 0.44 * grain.a), close * mix(0.45, 0.9, stone));
  if (stone > 0.0 && n.y < 0.5) {
    float course = floor(p.y / 0.42), x = p.x / (0.62 + 0.3 * hash1(course)) + hash1(course + 0.3), ex = abs(fract(x) - 0.5) * 0.7, ey = abs(fract(p.y / 0.42) - 0.5) * 0.42;
    float soft = 0.012 + px, joint = max(ramp(0.35 - 0.02 - soft, 0.35, ex), ramp(0.21 - 0.015 - soft, 0.21, ey)) * stone * (1.0 - ramp(0.03, 0.12, px));
    sf.color *= (1.0 - 0.22 * joint) * mix(1.0, 0.88 + 0.24 * hash2(vec2(floor(x), course)), stone); sf.open *= 1.0 - 0.3 * joint;
    bump += b * (fract(p.y / 0.42) > 0.5 ? 0.3 : -0.3) * joint;
  }
  sf.normal = normalize(face - lean + bump);
  // Splashed and dusty near the pavement, and less sky there.
  float foot = ramp(0.0, 1.3, ground + (coarse.b - 0.5) * 0.5);
  if (n.y < 0.6) { sf.color *= mix(0.74, 1.0, foot); sf.open *= mix(0.70, 1.0, ramp(0.0, 2.5, ground)); }
}

/**
 * Fills sf for one pixel. plane: direction of the smoothed surface, turned to the viewer; seenFront: 0 on back sides;
 * ground: height above the street. WINDOWS_HERE is false in tiles without any window.
 */
void dress(vec2 uv, vec3 plane, bool seenFront, float kind, float stone, float ground, vec3 view) {
  vec3 photo = crispPhoto(uv);
  float light = max(lightOf(photo), 0.003);
  // As in the game: the midday photo is flattened towards plain surface colour, and the blue leaves its shadows.
  vec3 tint = photo / light;
  tint = mix(tint, tint * vec3(1.12, 1.0, 0.80), 1.0 - ramp(0.02, 0.2, light));
  sf.color = clamp(tint * 0.54 * pow(light, 0.77), vec3(0.0), vec3(0.85));
  sf.normal = plane; sf.glow = vec3(0.0); sf.shine = 0.0; sf.gloss = 20.0; sf.open = 1.0; sf.sun = 1.0;
  if (!seenFront) return;
  if (kind > 1.5 && kind < 2.5) drawPaving(view);
  else if (kind > 2.5) {
    // Chimneys, skylights and gutters keep their photo.
    float red = photo.r / (photo.g + 0.002), fits = kind < 3.5 ? ramp(1.12, 1.45, red) : 1.0;
    drawWall(0.0, ground, 0.5);
    drawRoof(plane, kind, fits);
  } else {
    drawWall(kind > 0.5 ? stone : 0.0, ground, kind > 0.5 ? 1.0 : 0.6);
    if (WINDOWS_HERE && kind > 0.5 && findWindow(uv)) drawWindow(plane, view);
  }
}
`;
