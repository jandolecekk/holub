/** Prague. Buildings, bridges, terrain and photographed mesh: IPR Praha (CC BY). Water, points and routes: OpenStreetMap (ODbL). */
const IPR = 'https://services5.arcgis.com/SBTXIEUGWbqzUecw/arcgis/rest/services', TILES = 'https://tiles.arcgis.com/tiles/SBTXIEUGWbqzUecw/arcgis/rest/services';

export default {
  name: 'Praha', folder: '',
  area: { west: 14.399, south: 50.0795, east: 14.4285, north: 50.0935 },
  heights: [150, 450],
  buildings: { url: `${IPR}/Budovy_3D_WSL1/SceneServer/layers/0` },
  bridges: { url: `${IPR}/Budovy_3D_WSL2/SceneServer/layers/0` },
  terrain: { url: `${TILES}/3D_model_terenu_WEL/ImageServer/tile`, level: 15, nx: 641, nz: 433 },
  // Textured mesh of the whole city from oblique photos, summer 2023, IPR Praha (CC BY). The game streams it.
  photo: `${TILES}/praha2023_merged_WM/SceneServer/layers/0`,
  overpass: ['https://overpass-api.de/api/interpreter'],
  water: 3000,
  /** Memorials to victims. The game leaves them, and everyone near them, alone. */
  quiet: /obět|popraven|vražd|střelba|neznám|památce|padlý|odboj|Horákov|Palach|Havla/i,
  credits: ['Datový podklad © IPR Praha, CC BY 4.0', '© OpenStreetMap contributors, ODbL'],
};
