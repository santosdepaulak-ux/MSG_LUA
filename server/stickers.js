const BUILTIN = [
  { id: 'oi', label: 'Oi' },
  { id: 'ok', label: 'Ok' },
  { id: 'valeu', label: 'Valeu' },
  { id: 'risos', label: 'Haha' },
  { id: 'amei', label: 'Amei' },
  { id: 'joinha', label: 'Joinha' },
  { id: 'opa', label: 'Opa' },
  { id: 'tmj', label: 'Tmj' },
];

function isBuiltin(id) {
  return BUILTIN.some((item) => item.id === id);
}

function builtinPublic(item) {
  return {
    kind: 'builtin',
    ref: item.id,
    label: item.label,
    url: `/assets/stickers/${item.id}.png`,
  };
}

module.exports = { BUILTIN, isBuiltin, builtinPublic };
