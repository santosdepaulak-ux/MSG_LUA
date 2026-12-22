const WALLPAPERS = [
  { id: 'none', label: 'Padrão Lua' },
  { id: 'moon', label: 'Lua suave' },
  { id: 'forest', label: 'Floresta' },
  { id: 'dusk', label: 'Entardecer' },
  { id: 'paper', label: 'Papel antigo' },
  { id: 'ocean', label: 'Oceano' },
  { id: 'ember', label: 'Brasa' },
];

function isWallpaper(id) {
  return WALLPAPERS.some((item) => item.id === id);
}

module.exports = { WALLPAPERS, isWallpaper };
