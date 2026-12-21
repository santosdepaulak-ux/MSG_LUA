const COVER_TITLE = 'LUA I.A';

const COVER_BODIES = [
  'Créditos renovados em: 40 dias',
  'Créditos renovados em: 28 dias',
  'Créditos renovados em: 12 dias',
  'Créditos renovados em: 7 dias',
  'Sua cota semanal foi atualizada',
  'Limite de tokens restaurado',
  'Modelo Atria 2 disponível',
  'Processamento concluído',
  'Novo resumo pronto para revisão',
  'Sessão de análise disponível',
  'Backup automático concluído',
  'Preferências sincronizadas',
  'Fila de geração liberada',
  'Índice de memória atualizado',
  'Espaço de contexto liberado',
  'Sincronização do histórico concluída',
  'Atualização do modelo aplicada',
  'Assistente pronto para novas solicitações',
  'Quota gratuita renovada parcialmente',
  'Relatório diário gerado com sucesso',
];

function coverNotification() {
  const body = COVER_BODIES[Math.floor(Math.random() * COVER_BODIES.length)];
  return { title: COVER_TITLE, body };
}

module.exports = {
  COVER_TITLE,
  COVER_BODIES,
  coverNotification,
};
