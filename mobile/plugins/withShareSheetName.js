// expo-sharing names its share extension "expo-sharing-extension", and that is the label the iPhone
// Share sheet shows. Show the app's name there instead. List it before expo-sharing in app.json:
// mods run last-listed first, so this then runs after expo-sharing has written the file.
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

module.exports = function withShareSheetName(config) {
  return withDangerousMod(config, [
    "ios",
    (c) => {
      const plist = path.join(c.modRequest.platformProjectRoot, "expo-sharing-extension", "Info.plist");
      if (fs.existsSync(plist)) {
        const xml = fs.readFileSync(plist, "utf8");
        fs.writeFileSync(plist, xml.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${c.name}$2`));
      }
      return c;
    },
  ]);
};
