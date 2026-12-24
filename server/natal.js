const NATAL_CHOICES = ['Até Algum Dia…', 'Não Quero Parar'];

function natalChoiceLabel(choice) {
  return NATAL_CHOICES.includes(choice) ? choice : null;
}

module.exports = { NATAL_CHOICES, natalChoiceLabel };
