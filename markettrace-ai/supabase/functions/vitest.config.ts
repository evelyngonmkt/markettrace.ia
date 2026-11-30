import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Nos testes (Node), os imports "npm:..." das Edge Functions apontam para um stub:
// a lógica é testada com dependências injetadas; o Deno real carrega os pacotes de verdade.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^npm:.*$/, replacement: fileURLToPath(new URL('./_stubs/npm.ts', import.meta.url)) },
    ],
  },
});
