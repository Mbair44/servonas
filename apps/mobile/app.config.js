const fs = require("node:fs");
const path = require("node:path");

module.exports = ({config}) => {
  const file = process.env.GOOGLE_SERVICES_JSON;
  const localFile = path.join(__dirname, "google-services.json");
  const googleServicesFile = file || (fs.existsSync(localFile) ? localFile : undefined);
  return {
    ...config,
    android: {...config.android, ...(googleServicesFile ? {googleServicesFile} : {})},
  };
};
