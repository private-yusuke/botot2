// Do not read or write the operator's config.json during tests.
const config = structuredClone(require("../config-sample.json"));
config.apiURL = "https://example.invalid/api";
config.delay = 0;
require.cache[require.resolve("../built/config")] = {
  exports: { default: config },
};
module.exports = config;
