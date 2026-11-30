// Substitui imports 'npm:' nos testes do Node (a função real usa o Deno). Nunca é chamado nos testes.
export const createClient = (): never => {
  throw new Error('stub');
};
export const extractText = (): never => {
  throw new Error('stub');
};
export const getDocumentProxy = (): never => {
  throw new Error('stub');
};
