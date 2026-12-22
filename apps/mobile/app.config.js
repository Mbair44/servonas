const fs = require("node:fs");
const path = require("node:path");

module.exports = ({config}) => {
  const file = process.env.GOOGLE_SERVICES_JSON;
  const localFile = path.join(__dirname, "google-services.json");
  const googleServicesFile = file || (fs.existsSync(localFile) ? localFile : undefined);
  const androidRelease = process.env.EAS_BUILD === "true" &&
    process.env.EAS_BUILD_PLATFORM === "android" &&
    ["production", "play-internal", "apk-internal"].includes(process.env.EAS_BUILD_PROFILE);
  if (androidRelease && !googleServicesFile) {
    throw new Error("Configure the production GOOGLE_SERVICES_JSON EAS file variable before building Android.");
  }
  return {
    ...config,
    android: {...config.android, ...(googleServicesFile ? {googleServicesFile} : {})},
  };
};
