/**
 * Brno, the second city. Buildings, terrain, trees and lamps: Statutární město Brno, data.brno.cz (CC BY). Water, points and
 * routes: OpenStreetMap (ODbL). Reasons for the area and the lists: docs/research/brno.md. The game does not load it yet.
 */
const CITY = 'https://gis.brno.cz/ags1/rest/services';
/** Metres kept free of people, cars, missions and jokes. Smaller where only the thing itself must be left alone. */
const WIDE = 25, SMALL = 8;

export default {
  name: 'Brno', folder: 'brno',
  // The Red Army memorial stays just outside in the north, Mendlovo náměstí in the west.
  area: { west: 16.598, south: 49.1885, east: 16.615, north: 49.199 },
  datum: 200, heights: [180, 420],
  buildings: { url: `${CITY}/OMI/OMI_3D_budovy_lod2_wgs/SceneServer/layers/0`, degrees: true, join: 'RUIAN_IBO' },
  bridges: null,
  terrain: { url: `${CITY}/OMI/OMI_DMT_2019_wgs_elevation/ImageServer/tile`, level: 17, nx: 621, nz: 586 },
  photo: null,
  overpass: ['https://overpass-api.de/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter'],
  water: 3000,
  quiet: /obět|zemřel|rudoarm|malinovsk|karbon/i,
  around: { margin: 400, terrain: { level: 15, nx: 256, nz: 248 } },
  // National aerial photo of 17 June 2024. Baked small: it colours roofs and ground, facades come from elsewhere.
  colour: { url: 'https://ags.cuzk.gov.cz/arcgis1/rest/services/ORTOFOTO/MapServer', step: 0.3, tiles: [2, 2], quality: 78, far: 1 },
  trees: { url: 'https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/stromy_kere/FeatureServer/0', where: "druh_bio_kod LIKE '%stromy%' OR druh_bio_kod LIKE 'Stromy%'" },
  lamps: {
    url: `${CITY}/ODAE/ODAE_street_lights/FeatureServer/0`, field: 'typ_sv__místa',
    // Festive lights, garlands and lights set in the ground are left out.
    kinds: { Stožár: 'post', 'Stožár sadový': 'post', 'Stožár přechodový': 'post', Převěs: 'wire', Výložník: 'wall' },
    lantern: { field: 'typ_stožáru', starts: 'Hist' },
  },

  statues: {
    /** Old, not religious, and sure about both. Everything else is spared until somebody has looked at it. */
    targets: {
      w1306573068: { name: 'Parnas', why: 'fountain of the 1690s' },
      n12815425037: { name: 'Mamlas', why: 'one of four giants on a house of 1902' },
      n12815462088: { name: 'Mamlas', why: 'one of four giants on a house of 1902' },
      n12815466674: { name: 'Mamlas', why: 'one of four giants on a house of 1902' },
      n12815467701: { name: 'Mamlas', why: 'one of four giants on a house of 1902' },
      n7050623121: { why: 'bust of a mayor, 1883' },
      n5325563618: { why: 'by Jan Štursa, 1909' },
    },
    saint: /(^|socha |sousoší )(svat|svyt|sv\. )|trojic|morov/i,
    /** Modern works the dates in the map do not tell. The clock is to become our own caricature, never a copy. */
    modern: ['n1052733045', 'n3804678691', 'n12496771458', 'n1013135387', 'n914236036', 'n914236037', 'n1809641843', 'w1361432262', 'n4395457022', 'n7842454631'],
  },

  memorials: {
    /** Found by their tags, wherever they are. */
    tags: { stolperstein: { reach: 5, why: 'victim of the Nazis' }, war_memorial: { reach: WIDE, why: 'war victims' } },
    places: [
      { osm: 'n4299733367', reach: WIDE, why: 'young woman shot on 21 August 1969' },
      { osm: 'n13471012568', reach: SMALL, why: 'the same woman, in the park named after her' },
      { osm: 'n6123882048', reach: WIDE, why: 'man shot on 21 August 1969' },
      { osm: 'n11160359168', reach: WIDE, why: 'over 10,000 Jewish citizens deported from this station' },
      { osm: 'n5247459163', reach: SMALL, why: 'people deported to forced labour' },
      { osm: 'n12496771463', reach: SMALL, why: 'railway workers killed in 1944 and 1945' },
      { osm: 'n12496771464', reach: SMALL, why: 'railway workers killed from 1939 to 1945' },
      { osm: 'n1977366151', reach: WIDE, why: 'victims of totalitarian regimes' },
      { osm: 'n13470921463', reach: SMALL, why: 'three resistance movements; the map says it was not found' },
      { osm: 'n13119683474', reach: WIDE, why: 'victims of the years 1948 to 1989' },
      { osm: 'n13471012670', reach: SMALL, why: 'poet who died after prison' },
      { osm: 'n13907507478', reach: SMALL, why: 'poet who died after prison' },
      { osm: 'w52143518', reach: WIDE, why: 'fallen soldiers of the Red Army' },
      { osm: 'n3741595188', reach: SMALL, why: 'commander at the liberation of 1945' },
      { osm: 'n13471011616', reach: SMALL, why: 'Red Army headquarters of 1945' },
      { osm: 'n9081911281', reach: SMALL, why: 'staff of the Supreme Court killed on 20 November 1944' },
      { osm: 'n13470628686', reach: SMALL, why: 'the same air raid' },
      { osm: 'n13907087624', reach: SMALL, why: 'bank staff killed during the occupation' },
      { osm: 'n13907104218', reach: SMALL, why: 'city staff killed from 1938 to 1945' },
      { osm: 'n13471012569', reach: SMALL, why: 'destroyed synagogue' },
      { osm: 'n335442525', reach: WIDE, why: 'Italian prisoners who died at Špilberk' },
      { osm: 'n13275160371', reach: WIDE, why: 'Hungarian prisoners at Špilberk' },
      { osm: 'n13275197647', reach: WIDE, why: 'Italian prisoners at Špilberk' },
      { osm: 'n13275213903', reach: WIDE, why: 'Polish prisoners at Špilberk' },
      { osm: 'n13275213904', reach: WIDE, why: 'anti-fascists killed at Špilberk' },
      { osm: 'n13788465589', reach: SMALL, why: 'entrance of the former prison' },
      { osm: 'n1652118933', reach: WIDE, why: 'Orthodox victims of the occupation' },
      { osm: 'n5387293385', reach: SMALL, why: 'worker killed at the demonstration of 1905' },
      { osm: 'n5141281257', reach: WIDE, why: 'two firefighters killed on 8 January 2002' },
      { osm: 'n9757345944', reach: WIDE, why: 'two firefighters killed on 8 January 2002' },
      { osm: 'n13116077955', reach: WIDE, why: 'homeless man beaten to death in 2013' },
      { osm: 'n12745257535', reach: SMALL, why: 'died here in a traffic accident' },
      { osm: 'n13471011928', reach: SMALL, why: 'died here in an accident' },
      { osm: 'n6352951731', reach: WIDE, why: 'crypt with human remains' },
      // Not in OpenStreetMap. Latitude and longitude by address or from Wikidata, so only exact to the house.
      { at: [49.19643, 16.60816], reach: WIDE, why: 'ossuary under St James' },
      { at: [49.19161, 16.59845], reach: SMALL, why: 'cyclist killed in 2016' },
      ...[[49.19242, 16.6035], [49.1941, 16.6126], [49.19679, 16.60788], [49.19208, 16.61035], [49.19539, 16.61023], [49.19573, 16.60828], [49.19784, 16.60596],
        [49.19737, 16.61246], [49.19854, 16.60131], [49.19771, 16.59959], [49.1972, 16.61507], [49.19653, 16.61559], [49.19426, 16.61269], [49.18997, 16.6003], [49.19235, 16.60702]]
        .map((at) => ({ at, reach: SMALL, why: 'victims of the Nazis, stones that the map lacks' })),
    ],
  },
  credits: ['Statutární město Brno, data.brno.cz, CC BY 4.0', 'Ortofoto: ČÚZK, 2024, CC BY 4.0', '© OpenStreetMap contributors, ODbL'],
};
