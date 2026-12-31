import { defineConfig } from 'orval';

export default defineConfig({
  ruoyiApi: {
    input: process.env.ORVAL_INPUT || 'http://127.0.0.1:3000/docs/json',
    output: {
      mode: 'tags-split',
      target: 'src/api/generated',
      schemas: 'src/api/generated/model',
      client: 'axios-functions',
      override: {
        mutator: {
          path: 'src/utils/request.ts',
          name: 'orvalMutator',
        },
      },
    },
  },
});
