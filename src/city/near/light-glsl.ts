/**
 * ALL LIGHT OF THE NEAR CITY IS IN THIS FILE. To light it differently, change these texts; material.ts only
 * puts them in place of the chunks of a Lambert material named below.
 *
 * What the material hands over, all set before `nearLightStart`:
 *   diffuseColor.rgb   reflectance, linear
 *   normal             in view space, relief included
 *   nearFacing         normal in world space without relief
 *   nearOpen           0 to 1: how much of the sky reaches the spot, from the file
 *   nearRough          0 mirror to 1 dull
 *   nearMirror         0 to 1: how much of the sky it mirrors (glass 1, metal less, stone 0)
 *   nearLit            brightness of a lamp behind the glass
 *   vWorld             place in world metres
 * `SUN`, `towardsSun` and `horizonColor` come with the haze from world/atmosphere.ts.
 * Sun, hemisphere, environment and shadows are the lights of the scene: three.js calls the two functions here for each of them.
 */

/** In front of everything else in the fragment shader. */
export const nearLightDefines = '#define EVENING_BY_HAND\n';

/** How much the corners and narrow places of the file darken the light of the sky. */
const CORNERS = '0.55 + 0.45 * nearOpen';

/** Instead of <lights_lambert_pars_fragment>: how a surface answers light. */
export const nearLightPars = `
  varying vec3 vViewPosition;
  struct NearMaterial { vec3 diffuseColor; float shine; float power; float gloss; };
  void RE_Direct_Near(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in NearMaterial material, inout ReflectedLight reflectedLight) {
    float facing = dot(geometryNormal, directLight.direction);
    #ifdef NEAR_LEAVES
      facing = facing * 0.7 + 0.3; // light also comes through a crown
    #endif
    vec3 light = saturate(facing) * directLight.color;
    reflectedLight.directDiffuse += light * BRDF_Lambert(material.diffuseColor);
    #ifndef NEAR_LEAVES
      // The low sun glints on worn stone, metal and glass, most of all when they are seen flat.
      vec3 halfway = normalize(directLight.direction + geometryViewDir);
      float bend = 1.0 - saturate(dot(geometryViewDir, halfway)); bend *= bend;
      reflectedLight.directSpecular += light * (material.shine + material.gloss * bend * bend) * pow(saturate(dot(geometryNormal, halfway)), material.power) * (material.power + 8.0) * 0.0398;
    #endif
  }
  void RE_IndirectDiffuse_Near(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in NearMaterial material, inout ReflectedLight reflectedLight) {
    reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
  }
  #define RE_Direct RE_Direct_Near
  #define RE_IndirectDiffuse RE_IndirectDiffuse_Near`;

/** Instead of <lights_lambert_fragment>: right before the lights of the scene. */
export const nearLightStart = `
  NearMaterial material;
  material.diffuseColor = diffuseColor.rgb;
  float nearGloss = 1.0 - nearRough;
  material.shine = 0.04 * nearGloss + 0.5 * nearMirror * nearGloss;
  material.gloss = nearGloss * 0.9;
  material.power = exp2(1.0 + 9.0 * nearGloss);`;

/** Instead of <lights_fragment_end>: after them. */
export const nearLightEnd = `
  #include <lights_fragment_end>
  reflectedLight.indirectDiffuse += eveningLight(vWorld, nearFacing, -1.0) * diffuseColor.rgb;
  // In narrow places less sky, but walls and pavement give some of it back.
  reflectedLight.indirectDiffuse *= ${CORNERS};
  #ifndef NEAR_LEAVES
    // The sun in a window pane is far brighter than any picture can show. It is held at a warm gold, so the frames stay visible.
    vec3 glint = reflectedLight.directSpecular, gold = vec3(0.95, 0.55, 0.22);
    totalEmissiveRadiance += mix(glint, glint * gold / (glint + gold), nearMirror);
    if (nearMirror > 0.0 || nearLit > 0.0) {
      vec3 toEye = normalize(cameraPosition - vWorld), n = transformDirectionByInverseViewMatrix(normal, viewMatrix);
      float flat5 = pow(1.0 - saturate(dot(toEye, n)), 5.0);
      totalEmissiveRadiance += eveningMirror(reflect(-toEye, n), nearOpen) * nearMirror * (0.10 + 0.90 * flat5);
      // A lamp inside: seen best straight on, gone where the glass mirrors the sky. A street lamp mirrors nothing and is only a little dimmer at its rim.
      totalEmissiveRadiance += vec3(1.0, 0.60, 0.24) * nearLit * (1.0 - flat5 * (nearMirror > 0.0 ? 1.0 : 0.3));
    }
  #endif`;
