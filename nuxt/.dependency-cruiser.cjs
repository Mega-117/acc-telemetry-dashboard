// PIP-805 (17/12): import rules of the frontend, checked by scripts/quality_ratchet.mjs deps-graph.
module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'logic-never-imports-ui',
      comment: 'services, repositories and utils stay free of components and pages (pure logic apart from the UI)',
      severity: 'error',
      from: { path: '^app/(services|repositories|utils)/' },
      to: { path: '^app/(components|pages)/' },
    },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    enhancedResolveOptions: { extensions: ['.ts', '.js', '.mjs', '.vue', '.json'] },
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(node_modules|\\.nuxt|\\.output)' },
    tsPreCompilationDeps: true,
  },
}
