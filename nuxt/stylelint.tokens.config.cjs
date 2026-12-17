// PIP-805 (17/12): colors come from the design variables (app/assets/scss/_custom-properties.scss), never typed by hand.
// Checked as a ratchet by scripts/quality_ratchet.mjs style-tokens: old literals stay listed, new ones fail.
// Opus review 17/12: .scss files need the SCSS parser (they were unreadable, so never checked), and rgba(),
// colors inside shorthands (background, border, outline) must count too. A value that uses var() is fine.
module.exports = {
  extends: ['stylelint-config-recommended-vue/scss'],
  plugins: ['stylelint-declaration-strict-value'],
  overrides: [{ files: ['**/*.scss'], customSyntax: 'postcss-scss' }],
  rules: {
    'scale-unlimited/declaration-strict-value': [
      // expandShorthand reads the color inside background/border/outline; box-shadow cannot be split (known limit)
      ['/color$/', 'fill', 'stroke'],
      {
        expandShorthand: true,
        ignoreFunctions: false,
        ignoreValues: ['transparent', 'inherit', 'currentColor', 'currentcolor', 'none', 'initial', 'unset', '0', '/var\\(/', '/^\\$/'],
      },
    ],
  },
}
