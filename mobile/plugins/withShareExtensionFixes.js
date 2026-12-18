// Fixes for expo-sharing's iOS share extension ("expo-sharing-extension" target).
// List this plugin BEFORE expo-sharing in app.json: mods run last-listed first, so these then run
// after expo-sharing has added its target and files.
const fs = require("fs");
const path = require("path");
const { withDangerousMod, withXcodeProject } = require("expo/config-plugins");

const TARGET = "expo-sharing-extension";
const unquote = (s) => (typeof s === "string" ? s.replace(/^"(.*)"$/, "$1") : s);

// 1. expo-sharing adds its Info.plist to the project by path, and the Xcode library reuses the widget
//    extension's "Info.plist" file entry, so one entry sits in two groups and Xcode refuses to open
//    the project ("is a member of more than one group"). Give the share extension's group its own entries.
function withOwnFileReferences(config) {
  return withXcodeProject(config, (c) => {
    const objects = c.modResults.hash.project.objects;
    const groups = objects.PBXGroup;
    const refs = objects.PBXFileReference;
    const groupKeys = Object.keys(groups).filter((k) => !k.endsWith("_comment"));
    const owners = new Map();
    for (const k of groupKeys) for (const child of groups[k].children ?? []) owners.set(child.value, (owners.get(child.value) ?? 0) + 1);
    const shareGroup = groupKeys.find((k) => unquote(groups[k].name) === TARGET || unquote(groups[k].path) === TARGET);
    if (!shareGroup) return c;
    for (const child of groups[shareGroup].children ?? []) {
      if ((owners.get(child.value) ?? 0) < 2 || !refs[child.value]) continue;
      const uuid = c.modResults.generateUuid();
      refs[uuid] = { ...refs[child.value] };
      refs[`${uuid}_comment`] = refs[`${child.value}_comment`] ?? child.comment;
      child.value = uuid;
    }
    return c;
  });
}

// 2. The Share sheet shows the extension's display name, "expo-sharing-extension". Show the app's name.
function withShareSheetName(config) {
  return withDangerousMod(config, [
    "ios",
    (c) => {
      const plist = path.join(c.modRequest.platformProjectRoot, TARGET, "Info.plist");
      if (fs.existsSync(plist)) {
        const xml = fs.readFileSync(plist, "utf8");
        fs.writeFileSync(plist, xml.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${c.name}$2`));
      }
      return c;
    },
  ]);
}

module.exports = (config) => withShareSheetName(withOwnFileReferences(config));
