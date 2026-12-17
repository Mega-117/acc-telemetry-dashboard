// PIP-805 (17/12): colors come from the design variables (app/assets/scss/_custom-properties.scss), never typed by hand.
// Checked as a ratchet by scripts/quality_ratchet.mjs style-tokens: old literals stay listed, new ones fail.
module.exports = {
  extends: ['stylelint-config-recommended-vue/scss'],
  plugins: ['stylelint-declaration-strict-value'],
  rules: {
    'scale-unlimited/declaration-strict-value': [
      ['/color$/', 'background-color', 'fill', 'stroke', 'border-color'],
      { ignoreValues: ['transparent', 'inherit', 'currentColor', 'currentcolor', 'none', 'initial', 'unset'] },
    ],
  },
}
