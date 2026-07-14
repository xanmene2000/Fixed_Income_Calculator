/**
 * Duas regras aqui não são estilo, são a arquitetura:
 *  1. o motor não conhece a UI  → mantém o motor testável e portável
 *  2. o motor não usa float     → toFixed/parseFloat corrompem dinheiro em silêncio
 */
module.exports = {
  root: true,
  env: { es2022: true, node: true },
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  ignorePatterns: ['dist', 'node_modules', '*.cjs'],
  rules: {
    '@typescript-eslint/consistent-type-imports': 'error',
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
  },
  overrides: [
    {
      // O MOTOR: aritmética exata, sem I/O, sem React.
      //
      // Denylist (tudo em src/ menos a camada de app), não allowlist de diretórios:
      // com allowlist, criar src/fgc/ fazia o código novo escapar das regras em
      // silêncio — foi exatamente o que aconteceu. Assim, o padrão é ser vigiado, e
      // esquecer de atualizar esta lista falha para o lado seguro.
      files: ['src/**/*.ts'],
      excludedFiles: ['src/app/**'],
      rules: {
        'no-restricted-properties': [
          'error',
          { object: 'Number', property: 'toFixed', message: 'toFixed usa float: (1.005).toFixed(2) === "1.00". Use round() de @core/decimal.' },
          { object: 'Math', property: 'round', message: 'Math.round é binário e half-even. Use round() de @core/decimal.' },
          { object: 'Math', property: 'pow', message: 'Math.pow perde precisão no fator DI. Use Decimal.pow.' },
        ],
        'no-restricted-globals': [
          'error',
          { name: 'parseFloat', message: 'parseFloat produz float. Use D() de @core/decimal.' },
          { name: 'parseInt', message: 'Para valores monetários use D(). Number.parseInt só para índices.' },
        ],
        'no-restricted-syntax': [
          'error',
          {
            selector: "CallExpression > MemberExpression[property.name='toFixed']",
            message: 'toFixed é proibido no motor. Use round()/trunc() de @core/decimal.',
          },
          {
            selector: "NewExpression[callee.name='Date']",
            message: 'Date nativo tem fuso: new Date("2026-01-01") é 31/12 em GMT-3. Use PlainDate de @core/date.',
          },
        ],
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              { group: ['@app/*', '**/app/**', 'react', 'react-dom', 'zustand'],
                message: 'O motor não pode depender da camada de aplicação.' },
            ],
          },
        ],
      },
    },
    {
      // A UI: não conhece regra fiscal e não toca em Decimal fora da borda.
      files: ['src/app/**/*.ts', 'src/app/**/*.tsx'],
      excludedFiles: ['src/app/engine/**', 'src/app/format/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [
              { name: 'decimal.js',
                message: 'Decimal só circula em app/engine e app/format. A UI recebe strings prontas.' },
            ],
          },
        ],
      },
    },
    {
      // Fronteira autorizada: aqui o receptor de toFixed é sempre um Decimal, cujo
      // toFixed é exato. Concentrar num arquivo é o que permite manter a regra cega
      // (e portanto confiável) em todo o resto do motor.
      files: ['src/core/decimal.ts'],
      rules: { 'no-restricted-syntax': 'off' },
    },
    {
      files: ['tests/**/*.ts'],
      rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
    },
  ],
}
